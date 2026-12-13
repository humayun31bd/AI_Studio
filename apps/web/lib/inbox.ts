import { createHash, randomBytes } from 'node:crypto';
import { prisma, writeAudit, enqueueJob, type TxActor, type Prisma } from '@ams/db';
import { aiDemoMode, budgetStatus } from '@ams/ai';
import { applySettings, encryptJson, telegramConfigured, telegramMe, type InboundEvent } from '@ams/channels';
import { checkReply, nextStatus, previousMonth, replyWindow, slaState, THREAD_STATUSES, type Actor, type InboxProvider, type ThreadStatus } from '@ams/domain';
import { z } from 'zod';

/**
 * Unified inbox (roadmap step 4), web side: list/read threads, reply (queued to the worker),
 * notes, assignment, status, saved replies, AI reply drafts, WhatsApp number setup,
 * monthly reports and Telegram linking. Staff only.
 */
type A = Actor & TxActor;

export const INBOX_ROLES = ['account_manager', 'publisher', 'producer', 'admin'];
export const isInboxUser = (a: Actor) => !a.clientId && a.roles.some((r) => INBOX_ROLES.includes(r));
const must = (a: Actor) => {
  if (!isInboxUser(a)) throw new Error('not allowed');
};

export interface ThreadFilter {
  status?: string;
  mine?: boolean;
  unassigned?: boolean;
  clientId?: string;
  provider?: string;
  q?: string;
}

export async function listThreads(actor: A, f: ThreadFilter) {
  must(actor);
  const where: Prisma.InboxThreadWhereInput = { orgId: actor.orgId };
  if (f.status && (THREAD_STATUSES as readonly string[]).includes(f.status)) where.status = f.status;
  if (f.mine) where.assigneeId = actor.id;
  if (f.unassigned) where.assigneeId = null;
  if (f.clientId) where.clientId = f.clientId;
  if (f.provider) where.provider = f.provider;
  if (f.q?.trim()) {
    const q = f.q.trim().slice(0, 100);
    where.OR = [{ contactName: { contains: q, mode: 'insensitive' } }, { contactHandle: { contains: q, mode: 'insensitive' } }, { preview: { contains: q, mode: 'insensitive' } }];
  }
  const threads = await prisma.inboxThread.findMany({ where, orderBy: [{ lastMessageAt: 'desc' }], take: 100 });
  const counts = await prisma.inboxThread.groupBy({ by: ['status'], where: { orgId: actor.orgId }, _count: { _all: true } });
  const mine = await prisma.inboxThread.count({ where: { orgId: actor.orgId, assigneeId: actor.id, status: { not: 'closed' } } });
  const now = new Date();
  const order = { high: 0, normal: 1, low: 2 } as Record<string, number>;
  const rows = threads.map((t) => ({ ...t, sla: t.firstInboundAt && !t.firstResponseAt && t.status !== 'closed' ? slaState(t.firstInboundAt, null, t.priority, now) : null }));
  // open + urgent first, then newest
  rows.sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || (order[a.priority] ?? 1) - (order[b.priority] ?? 1) || b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
  return { threads: rows, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Record<string, number>, mine };
}

export async function loadThread(actor: A, id: string) {
  must(actor);
  const t = await prisma.inboxThread.findFirst({ where: { id, orgId: actor.orgId }, include: { messages: { orderBy: { at: 'asc' }, take: 300 } } });
  if (!t) return null;
  if (t.unread) await prisma.inboxThread.update({ where: { id: t.id }, data: { unread: 0 } });
  const account = await prisma.channelAccount.findUnique({ where: { id: t.channelAccountId }, select: { name: true, handle: true, provider: true, status: true } });
  const templates = await prisma.replyTemplate.findMany({ where: { orgId: actor.orgId, OR: [{ clientId: null }, { clientId: t.clientId }] }, orderBy: { title: 'asc' } });
  const win = replyWindow(t.provider as InboxProvider, t.kind as 'comment' | 'dm', t.lastInboundAt);
  return { thread: t, account, templates, window: win };
}

const Reply = z.object({ text: z.string().trim().min(1).max(10_000), aiDrafted: z.boolean().optional() });

/** Queue a reply. Rules: 24h window for DMs, per-network length limit. */
export async function reply(actor: A, threadId: string, raw: { text: unknown; aiDrafted?: unknown }) {
  must(actor);
  const i = Reply.parse({ text: raw.text, aiDrafted: raw.aiDrafted === true || raw.aiDrafted === 'on' || raw.aiDrafted === '1' });
  const t = await prisma.inboxThread.findFirstOrThrow({ where: { id: threadId, orgId: actor.orgId } });
  const errs = checkReply(t.provider as InboxProvider, t.kind as 'comment' | 'dm', i.text, t.lastInboundAt);
  if (errs.length) throw new Error(errs.join('; '));
  const m = await prisma.$transaction(async (tx) => {
    const m = await tx.inboxMessage.create({ data: { orgId: actor.orgId, threadId, direction: 'out', body: i.text, authorId: actor.id, status: 'queued', aiDrafted: !!i.aiDrafted } });
    await tx.inboxThread.update({ where: { id: threadId }, data: { status: nextStatus(t.status as ThreadStatus, 'reply'), assigneeId: t.assigneeId ?? actor.id, aiDraft: null, unread: 0 } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'inbox_thread', entityId: threadId, action: 'reply', after: { messageId: m.id, chars: i.text.length, ai: !!i.aiDrafted }, ip: actor.ip });
    return m;
  });
  await enqueueJob(prisma, 'inbox', 'send', { messageId: m.id }, { maxAttempts: 3 });
  return m;
}

export async function retryReply(actor: A, messageId: string) {
  must(actor);
  const m = await prisma.inboxMessage.findFirstOrThrow({ where: { id: messageId, orgId: actor.orgId } });
  if (m.status !== 'failed') throw new Error('only failed replies can be retried');
  await prisma.inboxMessage.update({ where: { id: m.id }, data: { status: 'queued', error: null } });
  await enqueueJob(prisma, 'inbox', 'send', { messageId: m.id }, { maxAttempts: 3 });
}

/** Internal note: visible to staff only, never sent. */
export async function addNote(actor: A, threadId: string, text: unknown) {
  must(actor);
  const body = z.string().trim().min(1).max(5000).parse(text);
  await prisma.inboxThread.findFirstOrThrow({ where: { id: threadId, orgId: actor.orgId } });
  return prisma.inboxMessage.create({ data: { orgId: actor.orgId, threadId, direction: 'note', body, authorId: actor.id, status: 'note' } });
}

export async function assign(actor: A, threadId: string, userId: string | null) {
  must(actor);
  const t = await prisma.inboxThread.findFirstOrThrow({ where: { id: threadId, orgId: actor.orgId } });
  if (userId) {
    const u = await prisma.user.findFirst({ where: { id: userId, orgId: actor.orgId, clientId: null, deletedAt: null } });
    if (!u) throw new Error('user not found');
  }
  await prisma.$transaction(async (tx) => {
    await tx.inboxThread.update({ where: { id: t.id }, data: { assigneeId: userId } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'inbox_thread', entityId: t.id, action: 'assign', before: { assigneeId: t.assigneeId }, after: { assigneeId: userId }, ip: actor.ip });
    if (userId && userId !== actor.id) await tx.notification.create({ data: { orgId: actor.orgId, userId, kind: 'inbox.assigned', titleBn: `ইনবক্স কথোপকথন আপনাকে দেওয়া হয়েছে: ${t.contactName ?? t.provider}`, titleEn: `Inbox conversation assigned to you: ${t.contactName ?? t.provider}`, link: `/studio/inbox?t=${t.id}` } });
  });
}

export async function setStatus(actor: A, threadId: string, status: string) {
  must(actor);
  const s = z.enum(THREAD_STATUSES).parse(status);
  const t = await prisma.inboxThread.findFirstOrThrow({ where: { id: threadId, orgId: actor.orgId } });
  await prisma.inboxThread.update({ where: { id: t.id }, data: { status: s } });
  await writeAudit(prisma, { orgId: actor.orgId, actorId: actor.id, entity: 'inbox_thread', entityId: t.id, action: `status.${s}`, ip: actor.ip });
}

/** AI reply suggestion: queued, lands in thread.aiDraft; a person edits and sends. */
export async function requestAiReply(actor: A, threadId: string) {
  must(actor);
  if (!process.env.OPENROUTER_API_KEY && !aiDemoMode()) throw new Error('OPENROUTER_API_KEY is not configured (Admin > Settings)');
  const b = await budgetStatus(prisma, actor.orgId);
  if (b.blocked) throw new Error('AI budget reached');
  const t = await prisma.inboxThread.findFirstOrThrow({ where: { id: threadId, orgId: actor.orgId }, include: { messages: { where: { direction: { in: ['in', 'out'] } }, orderBy: { at: 'desc' }, take: 12 } } });
  const brand = t.clientId ? await prisma.brand.findFirst({ where: { clientId: t.clientId, orgId: actor.orgId } }) : null;
  const kit = brand ? await prisma.brandKit.findFirst({ where: { brandId: brand.id } }) : null;
  const input = {
    channel: `${t.provider} ${t.kind}`,
    brand: { name: brand?.nameEn, nameBn: brand?.nameBn, tone: kit?.tone, forbiddenWords: kit?.forbiddenWords },
    conversation: t.messages.reverse().map((m) => `${m.direction === 'in' ? 'customer' : 'brand'}: ${m.body}`).join('\n'),
  };
  const run = await prisma.aiRun.create({ data: { orgId: actor.orgId, agent: 'reply_drafter', promptKey: 'reply_drafter', promptVersion: 0, model: 'pending', entity: 'inbox_thread', entityId: t.id, status: 'queued', input: input as object } });
  await enqueueJob(prisma, 'ai', 'reply_drafter', { runId: run.id, orgId: actor.orgId, agent: 'reply_drafter', input, entity: 'inbox_thread', entityId: t.id });
  return run.id;
}

/* ---------------------------------------------------------- saved replies */

export async function saveTemplate(actor: A, raw: { title: unknown; body: unknown; clientId?: unknown }) {
  must(actor);
  const title = z.string().trim().min(1).max(100).parse(raw.title);
  const body = z.string().trim().min(1).max(4000).parse(raw.body);
  const clientId = raw.clientId ? z.string().uuid().parse(raw.clientId) : null;
  return prisma.replyTemplate.create({ data: { orgId: actor.orgId, clientId, title, body, createdBy: actor.id } });
}
export async function deleteTemplate(actor: A, id: string) {
  must(actor);
  await prisma.replyTemplate.deleteMany({ where: { id, orgId: actor.orgId } });
}

/* ------------------------------------------------------------- WhatsApp */

/** Register a WhatsApp Cloud API number for a client. The token may be per number or global (WHATSAPP_TOKEN). */
export async function connectWhatsApp(actor: A, raw: { clientId: unknown; phoneNumberId: unknown; number: unknown; name: unknown; token?: unknown }) {
  if (!actor.roles.some((r) => r === 'admin' || r === 'account_manager')) throw new Error('not allowed');
  const i = z.object({ clientId: z.string().uuid(), phoneNumberId: z.string().regex(/^\d{6,25}$/, 'phone number id is digits'), number: z.string().trim().max(30), name: z.string().trim().min(1).max(100), token: z.string().trim().max(1000).optional() }).parse({ ...raw, token: raw.token || undefined });
  const acc = await prisma.channelAccount.upsert({
    where: { orgId_provider_externalId: { orgId: actor.orgId, provider: 'whatsapp', externalId: i.phoneNumberId } },
    update: { clientId: i.clientId, name: i.name, handle: i.number, status: 'active', ...(i.token ? { tokensEnc: encryptJson({ accessToken: i.token }) } : {}) },
    create: { orgId: actor.orgId, clientId: i.clientId, provider: 'whatsapp', externalId: i.phoneNumberId, name: i.name, handle: i.number, tokensEnc: encryptJson({ accessToken: i.token ?? '' }), createdBy: actor.id },
  });
  await writeAudit(prisma, { orgId: actor.orgId, actorId: actor.id, entity: 'channel_account', entityId: acc.id, action: 'connect.whatsapp', after: { phoneNumberId: i.phoneNumberId, number: i.number }, ip: actor.ip });
  return acc;
}

/** Test-channel inbound message (lets staff try the inbox before Meta approval). */
export async function simulateInbound(actor: A, raw: { accountId: unknown; name: unknown; text: unknown; kind: unknown }) {
  must(actor);
  const acc = await prisma.channelAccount.findFirstOrThrow({ where: { id: String(raw.accountId), orgId: actor.orgId, provider: 'test' } });
  const name = z.string().trim().min(1).max(80).parse(raw.name);
  const text = z.string().trim().min(1).max(2000).parse(raw.text);
  const kind = raw.kind === 'comment' ? 'comment' : 'dm';
  const uid = `sim-${createHash('sha1').update(name).digest('hex').slice(0, 10)}`;
  const ev: InboundEvent = { provider: 'test', accountExternalId: acc.externalId, kind, threadKey: kind === 'dm' ? `dm:${uid}` : `c:${uid}`, messageId: `sim-${randomBytes(6).toString('hex')}`, replyTo: uid, from: { id: uid, name }, text, at: new Date() };
  await enqueueJob(prisma, 'inbox', 'ingest', { events: [ev] });
  return ev;
}

/* -------------------------------------------------------------- reports */

export async function listReports(actor: A, clientId?: string) {
  if (actor.clientId) return prisma.clientReport.findMany({ where: { orgId: actor.orgId, clientId: actor.clientId, status: 'published' }, orderBy: { month: 'desc' } });
  must(actor);
  return prisma.clientReport.findMany({ where: { orgId: actor.orgId, ...(clientId ? { clientId } : {}) }, orderBy: [{ month: 'desc' }], take: 200 });
}

export async function loadReport(actor: A, id: string) {
  const r = await prisma.clientReport.findFirst({ where: { id, orgId: actor.orgId, ...(actor.clientId ? { clientId: actor.clientId, status: 'published' } : {}) } });
  if (!r) return null;
  if (!actor.clientId) must(actor);
  const client = await prisma.client.findUnique({ where: { id: r.clientId } });
  const run = r.aiRunId ? await prisma.aiRun.findUnique({ where: { id: r.aiRunId }, select: { status: true, error: true } }) : null;
  return { report: r, client, run };
}

export async function requestReport(actor: A, clientId: string, month?: string) {
  if (!actor.roles.some((r) => r === 'admin' || r === 'account_manager')) throw new Error('not allowed');
  await prisma.client.findFirstOrThrow({ where: { id: clientId, orgId: actor.orgId } });
  const m = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(month || previousMonth());
  const ex = await prisma.clientReport.findUnique({ where: { clientId_month: { clientId, month: m } } });
  if (ex?.status === 'published') throw new Error('already published; unpublish to rebuild');
  await enqueueJob(prisma, 'inbox', 'report', { orgId: actor.orgId, clientId, month: m, by: actor.id });
  return m;
}

export async function saveReport(actor: A, id: string, raw: { summaryBn: unknown; summaryEn: unknown }) {
  if (!actor.roles.some((r) => r === 'admin' || r === 'account_manager')) throw new Error('not allowed');
  const r = await prisma.clientReport.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  if (r.status === 'published') throw new Error('published reports are read-only');
  await prisma.clientReport.update({ where: { id }, data: { summaryBn: z.string().max(8000).parse(raw.summaryBn ?? ''), summaryEn: z.string().max(8000).parse(raw.summaryEn ?? '') } });
}

/** Publish to the client portal and notify the client's users in-app. */
export async function publishReport(actor: A, id: string, publish: boolean) {
  if (!actor.roles.some((r) => r === 'admin' || r === 'account_manager')) throw new Error('not allowed');
  const r = await prisma.clientReport.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  if (publish && !r.summaryBn.trim() && !r.summaryEn.trim()) throw new Error('write a summary first');
  await prisma.$transaction(async (tx) => {
    await tx.clientReport.update({ where: { id }, data: publish ? { status: 'published', publishedAt: new Date(), publishedBy: actor.id } : { status: 'draft', publishedAt: null, publishedBy: null } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'client_report', entityId: id, action: publish ? 'publish' : 'unpublish', ip: actor.ip });
    if (publish) {
      const users = await tx.user.findMany({ where: { orgId: actor.orgId, clientId: r.clientId, deletedAt: null }, select: { id: true } });
      for (const u of users) await tx.notification.create({ data: { orgId: actor.orgId, userId: u.id, kind: 'report.published', titleBn: `${r.month} মাসের রিপোর্ট প্রস্তুত`, titleEn: `Your ${r.month} report is ready`, link: `/portal/reports/${id}` } });
    }
  });
}

/* ------------------------------------------------------------- Telegram */

export async function telegramStatus(actor: A) {
  await applySettings(prisma).catch(() => null);
  const link = await prisma.telegramLink.findUnique({ where: { userId: actor.id } });
  let bot: string | null = null;
  if (telegramConfigured()) bot = (await telegramMe().catch(() => null))?.username ?? null;
  return { configured: telegramConfigured(), link, bot };
}

/** One-time code the user sends to the bot as "/start <code>" (valid 30 min). */
export async function telegramCode(actor: A) {
  if (actor.clientId) throw new Error('staff only');
  const code = randomBytes(5).toString('hex');
  await prisma.telegramLink.upsert({ where: { userId: actor.id }, update: { code, codeExpiresAt: new Date(Date.now() + 30 * 60_000) }, create: { orgId: actor.orgId, userId: actor.id, code, codeExpiresAt: new Date(Date.now() + 30 * 60_000) } });
  return code;
}

export async function telegramSetNotify(actor: A, on: boolean) {
  await prisma.telegramLink.update({ where: { userId: actor.id }, data: { notify: on, state: on ? { fwdAt: new Date().toISOString() } : {} } });
}

export async function telegramUnlink(actor: A) {
  await prisma.telegramLink.deleteMany({ where: { userId: actor.id } });
}
