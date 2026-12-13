import { randomBytes } from 'node:crypto';
import { prisma, enqueueJob, writeAudit } from '@ams/db';
import { PermanentError, decryptJson, parseWhatsAppStatuses, pollYouTubeComments, sendReply, telegramConfigured, telegramSend, type InboundEvent, type InboxNet, type Tokens } from '@ams/channels';
import { buildReport, monthRange, nextStatus, previousMonth, slaState, triage, type ReportPost, type ThreadStatus } from '@ams/domain';
import { loadTokens } from './social';
import { log } from './log';

/**
 * Unified inbox + monthly reports + Telegram forwarding (roadmap step 4), worker side.
 * Webhooks only enqueue; everything that touches networks or does heavy DB work runs here.
 */

const PRIO = { low: 0, normal: 1, high: 2 } as const;

async function tokensFor(acc: { id: string; provider: string; externalId: string; tokensEnc: string }): Promise<Tokens> {
  if (acc.provider === 'whatsapp' || acc.provider === 'test') return decryptJson<Tokens>(acc.tokensEnc);
  return (await loadTokens(acc)).tokens;
}

/** Store normalised inbound events. Idempotent: the same network message id is stored once. */
export async function ingestEvents(events: InboundEvent[]) {
  let created = 0, dup = 0, unknown = 0;
  for (const e of events) {
    if (!e.messageId || (!e.text && !e.attachments?.length)) continue;
    const acc = await prisma.channelAccount.findFirst({ where: { provider: e.provider, externalId: e.accountExternalId, status: { not: 'disconnected' } } });
    if (!acc) {
      unknown++;
      continue;
    }
    const contactId = e.echo ? e.replyTo : e.from.id || e.replyTo;
    let th = await prisma.inboxThread.findUnique({ where: { channelAccountId_threadKey: { channelAccountId: acc.id, threadKey: e.threadKey } } });
    if (!th) {
      th = await prisma.inboxThread
        .create({
          data: {
            orgId: acc.orgId,
            clientId: acc.clientId,
            channelAccountId: acc.id,
            provider: e.provider,
            kind: e.kind,
            threadKey: e.threadKey,
            replyTo: e.replyTo,
            postExternalId: e.postId ?? null,
            contactId,
            contactName: e.echo ? null : (e.from.name ?? null),
            contactHandle: e.echo ? null : (e.from.handle ?? null),
            lastMessageAt: e.at,
          },
        })
        .catch(() => prisma.inboxThread.findUniqueOrThrow({ where: { channelAccountId_threadKey: { channelAccountId: acc.id, threadKey: e.threadKey } } }));
    }
    if (await prisma.inboxMessage.findUnique({ where: { threadId_externalId: { threadId: th.id, externalId: e.messageId } } })) {
      dup++;
      continue;
    }
    if (e.echo) {
      // our own reply echoed back (or sent from the native app): store as outbound, no unread
      await prisma.inboxMessage.create({ data: { orgId: th.orgId, threadId: th.id, direction: 'out', externalId: e.messageId, body: e.text, status: 'sent', at: e.at } });
      await prisma.inboxThread.update({ where: { id: th.id }, data: { lastMessageAt: e.at, firstResponseAt: th.firstResponseAt ?? e.at } });
      created++;
      continue;
    }
    const tr = triage(e.text);
    const prio = PRIO[tr.priority] > PRIO[th.priority as keyof typeof PRIO] ? tr.priority : th.priority;
    await prisma.$transaction([
      prisma.inboxMessage.create({ data: { orgId: th.orgId, threadId: th.id, direction: 'in', externalId: e.messageId, body: e.text, attachments: (e.attachments ?? []) as object, at: e.at } }),
      prisma.inboxThread.update({
        where: { id: th.id },
        data: {
          status: nextStatus(th.status as ThreadStatus, 'inbound'),
          unread: { increment: 1 },
          preview: e.text.slice(0, 200),
          priority: prio,
          tags: [...new Set([...th.tags, ...tr.tags])],
          lastInboundAt: e.at,
          lastMessageAt: e.at,
          firstInboundAt: th.firstInboundAt ?? e.at,
          contactName: th.contactName ?? e.from.name ?? null,
          contactHandle: th.contactHandle ?? e.from.handle ?? null,
          replyTo: e.kind === 'comment' ? th.replyTo : e.replyTo,
        },
      }),
    ]);
    if (th.assigneeId) {
      await prisma.notification.create({ data: { orgId: th.orgId, userId: th.assigneeId, kind: 'inbox.message', titleBn: `নতুন মেসেজ: ${th.contactName ?? e.from.name ?? e.provider}`, titleEn: `New message: ${th.contactName ?? e.from.name ?? e.provider}`, link: `/studio/inbox?t=${th.id}` } });
    }
    created++;
  }
  return { created, dup, unknown };
}

/** WhatsApp delivery receipts. */
export async function applyStatuses(body: unknown) {
  let n = 0;
  for (const s of parseWhatsAppStatuses(body)) {
    const r = await prisma.inboxMessage.updateMany({ where: { externalId: s.messageId, direction: 'out' }, data: s.status === 'failed' ? { status: 'failed', error: s.error ?? 'failed' } : { status: s.status === 'read' || s.status === 'delivered' ? 'sent' : 'sent' } });
    n += r.count;
  }
  return { updated: n };
}

/** Send one queued reply. Transient errors rethrow (queue retries); permanent ones mark it failed. */
export async function sendQueued(messageId: string, attempt = 1, maxAttempts = 3) {
  const m = await prisma.inboxMessage.findUnique({ where: { id: messageId }, include: { thread: true } });
  if (!m || m.status !== 'queued') return { skipped: m?.status ?? 'missing' };
  const acc = await prisma.channelAccount.findUniqueOrThrow({ where: { id: m.thread.channelAccountId } });
  try {
    if (acc.status === 'disconnected') throw new PermanentError('account disconnected');
    const tokens = await tokensFor(acc);
    const ext = await sendReply(m.thread.provider as InboxNet, tokens, acc.externalId, { kind: m.thread.kind as 'comment' | 'dm', replyTo: m.thread.replyTo }, m.body);
    const now = new Date();
    await prisma.$transaction([
      prisma.inboxMessage.update({ where: { id: m.id }, data: { status: 'sent', externalId: ext, error: null, at: now } }),
      prisma.inboxThread.update({ where: { id: m.thread.id }, data: { firstResponseAt: m.thread.firstResponseAt ?? now, lastMessageAt: now } }),
    ]);
    return { sent: ext };
  } catch (e) {
    const permanent = e instanceof PermanentError || attempt >= maxAttempts;
    if (!permanent) throw e;
    const msg = (e as Error).message.slice(0, 500);
    await prisma.inboxMessage.update({ where: { id: m.id }, data: { status: 'failed', error: msg } });
    if (m.authorId) await prisma.notification.create({ data: { orgId: m.orgId, userId: m.authorId, kind: 'inbox.failed', titleBn: `উত্তর পাঠানো যায়নি: ${msg.slice(0, 80)}`, titleEn: `Reply not sent: ${msg.slice(0, 80)}`, link: `/studio/inbox?t=${m.thread.id}` } });
    return { failed: msg };
  }
}

/** Cron: poll YouTube comments (no webhook exists). */
export async function pollYouTube() {
  const accs = await prisma.channelAccount.findMany({ where: { provider: 'youtube', status: 'active' } });
  let total = 0;
  for (const a of accs) {
    try {
      const meta = (a.meta ?? {}) as { inboxPolledAt?: string };
      const since = meta.inboxPolledAt ? new Date(meta.inboxPolledAt) : new Date(Date.now() - 7 * 86_400_000);
      const started = new Date();
      const ev = await pollYouTubeComments(await tokensFor(a), a.externalId, since);
      total += (await ingestEvents(ev)).created;
      await prisma.channelAccount.update({ where: { id: a.id }, data: { meta: { ...meta, inboxPolledAt: started.toISOString() } } });
    } catch (e) {
      log.warn({ account: a.id, err: (e as Error).message }, 'youtube inbox poll failed');
    }
  }
  return { accounts: accs.length, created: total };
}

/* --------------------------------------------------------------- reports */

/** Build (or rebuild, while draft) a client's month report from our own data, then queue the AI summary. */
export async function generateReport(orgId: string, clientId: string, month: string, opts: { ai?: boolean; by?: string | null } = {}) {
  const { from, to } = monthRange(month);
  const existing = await prisma.clientReport.findUnique({ where: { clientId_month: { clientId, month } } });
  if (existing?.status === 'published') return { skipped: 'published', id: existing.id };
  const pubs = await prisma.publication.findMany({
    where: { orgId, publishedAt: { gte: from, lt: to }, status: 'published', channelAccount: { clientId } },
    include: { channelAccount: true, post: true, metrics: { orderBy: { date: 'desc' }, take: 1 } },
  });
  const posts: ReportPost[] = pubs.map((p) => {
    const m = p.metrics[0];
    return { id: p.id, name: p.post?.name ?? p.externalPostId ?? p.id, network: p.channelAccount.provider, publishedAt: p.publishedAt!.toISOString(), url: p.url, views: m?.views ?? 0, reach: m?.reach ?? 0, likes: m?.likes ?? 0, comments: m?.comments ?? 0, shares: m?.shares ?? 0, saves: m?.saves ?? 0 };
  });
  const threads = await prisma.inboxThread.findMany({ where: { orgId, clientId, firstInboundAt: { gte: from, lt: to } } });
  const fr = threads.filter((t) => t.firstResponseAt && t.firstInboundAt).map((t) => Math.round((t.firstResponseAt!.getTime() - t.firstInboundAt!.getTime()) / 60_000));
  const breached = threads.filter((t) => t.firstInboundAt && slaState(t.firstInboundAt, t.firstResponseAt, t.priority, t.firstResponseAt ?? to).breached).length;
  const delivered = await prisma.job.count({ where: { orgId, clientId, updatedAt: { gte: from, lt: to }, OR: [{ stage: 'publish' }, { status: { in: ['delivered', 'closed', 'published'] } }] } });
  const inProgress = await prisma.job.count({ where: { orgId, clientId, stage: { in: ['brief', 'assignment', 'production', 'review'] } } });
  const prevMonth = previousMonth(from);
  const prev = await prisma.clientReport.findUnique({ where: { clientId_month: { clientId, month: prevMonth } } });
  const pd = prev?.data as { totals?: { views: number; engagement: number; posts: number } } | undefined;
  const data = buildReport({ month, posts, inbox: { threads: threads.length, replied: fr.length, firstResponseMins: fr, breached }, jobs: { delivered, inProgress }, previous: pd?.totals ? { views: pd.totals.views, engagement: pd.totals.engagement, posts: pd.totals.posts } : null });
  const rep = existing
    ? await prisma.clientReport.update({ where: { id: existing.id }, data: { data: data as object } })
    : await prisma.clientReport.create({ data: { orgId, clientId, month, data: data as object } });
  await writeAudit(prisma, { orgId, actorId: opts.by ?? undefined, entity: 'client_report', entityId: rep.id, action: existing ? 'regenerate' : 'generate', after: { month, posts: posts.length } });
  if (opts.ai !== false) {
    const input = { metrics: data, targets: {}, spend: {} };
    const run = await prisma.aiRun.create({ data: { orgId, agent: 'performance_summariser', promptKey: 'performance_summariser', promptVersion: 0, model: 'pending', entity: 'client_report', entityId: rep.id, status: 'queued', input: input as object } });
    await enqueueJob(prisma, 'ai', 'performance_summariser', { runId: run.id, orgId, agent: 'performance_summariser', input, entity: 'client_report', entityId: rep.id });
    await prisma.clientReport.update({ where: { id: rep.id }, data: { aiRunId: run.id } });
  }
  return { id: rep.id };
}

/** AI summary arrives: fill only fields staff has not written yet. */
export async function applyReportSummary(reportId: string, o: { summary_bn: string; summary_en: string; wins: string[]; issues: string[]; next_actions: string[] }) {
  const r = await prisma.clientReport.findUnique({ where: { id: reportId } });
  if (!r || r.status === 'published') return;
  await prisma.clientReport.update({
    where: { id: r.id },
    data: { summaryBn: r.summaryBn || o.summary_bn, summaryEn: r.summaryEn || o.summary_en, highlights: { wins: o.wins, issues: o.issues, next_actions: o.next_actions } },
  });
}

/** Cron (daily): on the 1st-3rd, draft last month's report for every client with social accounts. */
export async function monthlyReports(now = new Date()) {
  if (now.getUTCDate() > 3) return { skipped: 'not start of month' };
  const month = previousMonth(now);
  const accs = await prisma.channelAccount.findMany({ where: { clientId: { not: null } }, select: { orgId: true, clientId: true }, distinct: ['clientId'] });
  let made = 0;
  for (const a of accs) {
    const exists = await prisma.clientReport.findUnique({ where: { clientId_month: { clientId: a.clientId!, month } } });
    if (exists) continue;
    const r = await generateReport(a.orgId, a.clientId!, month);
    made++;
    const ams = await prisma.user.findMany({ where: { orgId: a.orgId, deletedAt: null, clientId: null, roles: { some: { role: { rbac: { in: ['account_manager', 'admin'] } } } } }, select: { id: true } });
    for (const u of ams) await prisma.notification.create({ data: { orgId: a.orgId, userId: u.id, kind: 'report.draft', titleBn: `${month} এর ক্লায়েন্ট রিপোর্ট খসড়া তৈরি, দেখে প্রকাশ করুন`, titleEn: `Client report for ${month} drafted, review and publish`, link: `/studio/reports/${r.id}` } });
  }
  return { month, made };
}

/* -------------------------------------------------------------- Telegram */

/** Cron (every minute): forward new in-app notifications to staff who opted in. */
export async function forwardToTelegram() {
  if (!telegramConfigured()) return { skipped: 'no bot token' };
  const links = await prisma.telegramLink.findMany({ where: { notify: true, chatId: { not: null } } });
  let sent = 0;
  for (const l of links) {
    const st = (l.state ?? {}) as { fwdAt?: string };
    const since = st.fwdAt ? new Date(st.fwdAt) : l.linkedAt ?? new Date();
    const ns = await prisma.notification.findMany({ where: { userId: l.userId, createdAt: { gt: since } }, orderBy: { createdAt: 'asc' }, take: 20 });
    if (!ns.length) continue;
    const base = process.env.APP_URL || '';
    try {
      for (const n of ns) {
        await telegramSend(l.chatId!, `🔔 ${n.titleBn}\n${n.titleEn}${n.link ? `\n${base}/bn${n.link}` : ''}`);
        sent++;
      }
    } catch (e) {
      log.warn({ user: l.userId, err: (e as Error).message }, 'telegram forward failed');
    }
    await prisma.telegramLink.update({ where: { id: l.id }, data: { state: { ...st, fwdAt: ns[ns.length - 1]!.createdAt.toISOString() } } });
  }
  return { sent };
}

export const newLinkCode = () => randomBytes(4).toString('hex');
