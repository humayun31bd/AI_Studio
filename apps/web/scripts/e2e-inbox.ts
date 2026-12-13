/**
 * Unified inbox + monthly report + Telegram bot acceptance check (demo AI, test channel, real DB):
 * signed Meta webhook parsing -> idempotent ingest + triage -> list/filter -> reply rules (24h window,
 * length) -> queued send via worker -> failure + retry -> notes/assign/notifications -> AI reply draft ->
 * report build from publications + inbox -> AI summary -> publish -> client sees it -> Telegram link + /inbox + /r.
 * Run: pnpm --filter @ams/web e2e:inbox
 */
import { createHmac } from 'node:crypto';
import { prisma } from '@ams/db';
import type { Role } from '@ams/domain';
import { parseMetaWebhook, verifyMetaSignature, type InboundEvent } from '@ams/channels';
import * as inbox from '../lib/inbox';
import * as social from '../lib/social';
import { handleTelegramUpdate } from '../lib/telegram';
import { applyStatuses, generateReport, ingestEvents, sendQueued } from '../../worker/src/inbox';
import { aiProcessor } from '../../worker/src/processors';

const ORG = '00000000-0000-4000-8000-000000000001';

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}
async function fails(fn: () => Promise<unknown>, re?: RegExp) {
  try {
    await fn();
    return false;
  } catch (e) {
    return re ? re.test((e as Error).message) : true;
  }
}
type Act = Parameters<typeof inbox.reply>[0];
async function actorWith(rbac: Role): Promise<Act> {
  const u = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, deletedAt: null, ...(rbac === 'client' ? { clientId: { not: null } } : { clientId: null }), roles: { some: { role: { rbac } } } } });
  const roles = await prisma.userRole.findMany({ where: { userId: u.id }, include: { role: true } });
  return { id: u.id, orgId: ORG, roles: roles.map((r) => r.role.rbac as Role), clientId: u.clientId, ip: '10.0.0.9' } as never;
}
/** Run queued inbox jobs the way the worker would. */
async function drainInbox() {
  const qs = await prisma.queueJob.findMany({ where: { queue: 'inbox', status: 'queued' }, orderBy: { createdAt: 'asc' } });
  for (const q of qs) {
    const d = q.data as any;
    await prisma.queueJob.update({ where: { id: q.id }, data: { status: 'done' } });
    if (q.name === 'ingest') await ingestEvents((d.events as InboundEvent[]).map((e) => ({ ...e, at: new Date(e.at) })));
    else if (q.name === 'send') await sendQueued(d.messageId, 3, 3);
    else if (q.name === 'statuses') await applyStatuses(d.body);
    else if (q.name === 'report') await generateReport(d.orgId, d.clientId, d.month, { by: d.by });
  }
  return qs.length;
}
async function drainAi(entityId: string) {
  const q = await prisma.queueJob.findFirstOrThrow({ where: { queue: 'ai', status: 'queued', data: { path: ['entityId'], equals: entityId } }, orderBy: { createdAt: 'desc' } });
  await prisma.queueJob.update({ where: { id: q.id }, data: { status: 'done' } });
  return aiProcessor({ id: q.id, name: q.name, data: q.data as never });
}

async function main() {
  process.env.AI_MOCK = '1';
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.TELEGRAM_BOT_TOKEN;
  const tag = Date.now().toString(36);
  const AM = await actorWith('account_manager');
  const ADMIN = await actorWith('admin');
  const CL = await actorWith('client');
  const clientId = (CL as { clientId: string }).clientId;
  // clean slate for the queue so drains only see our jobs
  await prisma.queueJob.updateMany({ where: { queue: 'inbox', status: 'queued' }, data: { status: 'done' } });

  // ---- webhook signature + parsing
  const secret = 'e2e-secret';
  const body = JSON.stringify({ object: 'page', entry: [{ id: 'PAGE1', messaging: [{ sender: { id: 'U1' }, recipient: { id: 'PAGE1' }, timestamp: Date.now(), message: { mid: 'm1', text: 'hi' } }] }] });
  const sig = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  assert(verifyMetaSignature(body, sig, secret) && !verifyMetaSignature(body + ' ', sig, secret) && !verifyMetaSignature(body, null, secret), 'Meta signature: valid passes, tampered/missing rejected');
  const pe = parseMetaWebhook(JSON.parse(body));
  assert(pe.length === 1 && pe[0]!.kind === 'dm' && pe[0]!.provider === 'facebook', 'Messenger DM parsed to a normalised event');

  // ---- test account + ingest
  await social.addManualAccount(AM as never, { clientId, provider: 'test', externalId: `e2e-inbox-${tag}`, name: `E2E Inbox ${tag}` });
  const acc = await prisma.channelAccount.findFirstOrThrow({ where: { orgId: ORG, provider: 'test', externalId: `e2e-inbox-${tag}` } });
  assert(await fails(() => inbox.simulateInbound(CL, { accountId: acc.id, name: 'x', text: 'y', kind: 'dm' })), 'client cannot use the inbox');
  const ev = await inbox.simulateInbound(AM, { accountId: acc.id, name: `রহিম ${tag}`, text: 'দাম কত? আগের অর্ডারে প্রতারণা হয়েছে, টাকা ফেরত চাই', kind: 'dm' });
  await drainInbox();
  const again = await ingestEvents([{ ...ev, at: new Date(ev.at) }]);
  assert(again.dup === 1 && again.created === 0, 'same network message ingested twice is stored once');
  let th = await prisma.inboxThread.findFirstOrThrow({ where: { channelAccountId: acc.id, threadKey: ev.threadKey }, include: { messages: true } });
  assert(th.messages.length === 1 && th.unread === 1 && th.status === 'open' && th.clientId === clientId, 'thread created: 1 message, unread, open, linked to client');
  assert(th.priority === 'high' && th.tags.includes('complaint') && th.tags.includes('question'), `triage: complaint -> high priority + tags (${th.tags.join(',')})`);
  await inbox.simulateInbound(AM, { accountId: acc.id, name: `করিম ${tag}`, text: 'nice video', kind: 'comment' });
  await drainInbox();
  const unk = await ingestEvents([{ ...ev, accountExternalId: 'nope', messageId: 'zz' }]);
  assert(unk.unknown === 1, 'event for an unknown account is ignored');

  const list = await inbox.listThreads(AM, { status: 'open', q: tag });
  assert(list.threads.length === 2 && list.threads[0]!.id === th.id, 'list: both threads, urgent first');
  assert((await inbox.listThreads(AM, { status: 'open', q: `করিম ${tag}` })).threads.length === 1, 'search by contact name (Bangla)');
  const opened = await inbox.loadThread(AM, th.id);
  assert(opened?.window.open && opened.thread.unread === 1, 'DM reply window open');
  assert((await prisma.inboxThread.findUniqueOrThrow({ where: { id: th.id } })).unread === 0, 'opening clears unread');

  // ---- reply rules + send
  assert(await fails(() => inbox.reply(AM, th.id, { text: '   ' })), 'empty reply rejected');
  assert(await fails(() => inbox.reply(AM, th.id, { text: 'x'.repeat(5001) })), 'reply over channel limit rejected');
  const m = await inbox.reply(AM, th.id, { text: 'ধন্যবাদ! দাম ৫০০ টাকা।' });
  th = await prisma.inboxThread.findUniqueOrThrow({ where: { id: th.id }, include: { messages: true } });
  assert(m.status === 'queued' && th.assigneeId === AM.id && th.status === 'pending', 'reply queued, thread auto-assigned + waiting for customer');
  await drainInbox();
  const sent = await prisma.inboxMessage.findUniqueOrThrow({ where: { id: m.id } });
  th = await prisma.inboxThread.findUniqueOrThrow({ where: { id: th.id }, include: { messages: true } });
  assert(sent.status === 'sent' && !!sent.externalId && !!th.firstResponseAt, 'worker sent it (external id, first response time set)');
  const ws = await applyStatuses({ entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: sent.externalId, status: 'failed', errors: [{ title: 'blocked' }] }] } }] }] });
  assert(ws.updated === 1 && (await prisma.inboxMessage.findUniqueOrThrow({ where: { id: m.id } })).status === 'failed', 'WhatsApp-style failed receipt marks the message failed');

  // failure path: '#fail' makes the test channel fail permanently
  const bad = await inbox.reply(AM, th.id, { text: 'this will #fail' });
  await drainInbox();
  const badRow = await prisma.inboxMessage.findUniqueOrThrow({ where: { id: bad.id } });
  assert(badRow.status === 'failed' && !!badRow.error, `failed send stored with error (${badRow.error})`);
  assert(!!(await prisma.notification.findFirst({ where: { userId: AM.id, kind: 'inbox.failed', link: { contains: th.id } } })), 'author notified in-app about the failure');
  await prisma.inboxMessage.update({ where: { id: bad.id }, data: { body: 'fixed text' } });
  await inbox.retryReply(AM, bad.id);
  await drainInbox();
  assert((await prisma.inboxMessage.findUniqueOrThrow({ where: { id: bad.id } })).status === 'sent', 'retry sends it');
  assert(await fails(() => inbox.retryReply(AM, bad.id), /only failed/), 'cannot retry a sent reply');

  // 24h window (test channel is exempt, so check it as a WhatsApp thread)
  await prisma.inboxThread.update({ where: { id: th.id }, data: { provider: 'whatsapp', lastInboundAt: new Date(Date.now() - 25 * 3600_000) } });
  assert(await fails(() => inbox.reply(AM, th.id, { text: 'late' }), /24-hour/), 'DM reply blocked after the 24h window');
  assert((await inbox.loadThread(AM, th.id))!.window.open === false, 'UI sees the window closed');
  await prisma.inboxThread.update({ where: { id: th.id }, data: { provider: 'test', lastInboundAt: new Date() } });

  // ---- notes, assignment, status, inbound reopens
  await inbox.addNote(AM, th.id, 'VIP customer');
  const note = await prisma.inboxMessage.findFirstOrThrow({ where: { threadId: th.id, direction: 'note' } });
  assert(note.status === 'note' && !(await prisma.queueJob.findFirst({ where: { queue: 'inbox', status: 'queued' } })), 'note stored, nothing sent');
  await inbox.assign(AM, th.id, ADMIN.id);
  assert(!!(await prisma.notification.findFirst({ where: { userId: ADMIN.id, kind: 'inbox.assigned', link: { contains: th.id } } })), 'assignee notified');
  assert(await fails(() => inbox.assign(AM, th.id, CL.id)), 'cannot assign to a client user');
  await inbox.setStatus(AM, th.id, 'closed');
  await ingestEvents([{ ...ev, messageId: `again-${tag}`, text: 'আরেকটা প্রশ্ন', at: new Date() }]);
  th = await prisma.inboxThread.findUniqueOrThrow({ where: { id: th.id }, include: { messages: true } });
  assert(th.status === 'open', 'new inbound message reopens a closed thread');
  assert(!!(await prisma.notification.findFirst({ where: { userId: ADMIN.id, kind: 'inbox.message', link: { contains: th.id } } })), 'assignee notified of new message');

  // ---- AI reply draft
  await inbox.requestAiReply(AM, th.id);
  await drainAi(th.id);
  th = await prisma.inboxThread.findUniqueOrThrow({ where: { id: th.id }, include: { messages: true } });
  assert(!!th.aiDraft && /[\u0980-\u09FF]/.test(th.aiDraft), 'AI draft lands on the thread (Bangla for a Bangla conversation)');
  const aiSent = await inbox.reply(AM, th.id, { text: th.aiDraft!.replace(/^⚠[^\n]*\n/, ''), aiDrafted: '1' });
  assert(aiSent.aiDrafted && (await prisma.inboxThread.findUniqueOrThrow({ where: { id: th.id } })).aiDraft === null, 'sending clears the draft; message flagged AI-drafted');
  await drainInbox();

  // ---- saved replies
  const tpl = await inbox.saveTemplate(AM, { title: `Price ${tag}`, body: 'হ্যালো {name}, দাম ৫০০ টাকা।', clientId });
  assert((await inbox.loadThread(AM, th.id))!.templates.some((t) => t.id === tpl.id), 'client-specific saved reply offered on its threads');
  await inbox.deleteTemplate(AM, tpl.id);

  // ---- monthly report
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const post = await prisma.socialPost.create({ data: { orgId: ORG, clientId, name: `E2E report post ${tag}`, status: 'published', createdBy: AM.id } as never });
  const pub = await prisma.publication.create({ data: { orgId: ORG, postId: post.id, channelAccountId: acc.id, status: 'published', publishedAt: now, externalPostId: `p-${tag}`, url: 'https://example.com/p' } as never });
  await prisma.metricSnapshot.create({ data: { orgId: ORG, publicationId: pub.id, date: now, views: 1200, reach: 1000, likes: 80, comments: 12, shares: 5, saves: 3 } as never });
  await prisma.clientReport.deleteMany({ where: { clientId, month } });
  assert(await fails(() => inbox.requestReport(CL, clientId, month)), 'client cannot build reports');
  await inbox.requestReport(AM, clientId, month);
  await drainInbox();
  let rep = await prisma.clientReport.findUniqueOrThrow({ where: { clientId_month: { clientId, month } } });
  const data = rep.data as any;
  assert(data.totals.posts >= 1 && data.totals.views >= 1200 && data.byNetwork.test?.posts >= 1 && data.top.length >= 1, `report numbers from publications (posts ${data.totals.posts}, views ${data.totals.views})`);
  assert(data.inbox.threads >= 2 && data.inbox.replied >= 1, `report includes inbox (threads ${data.inbox.threads}, replied ${data.inbox.replied})`);
  assert(await fails(() => inbox.publishReport(AM, rep.id, true), /summary/), 'cannot publish without a summary');
  await drainAi(rep.id);
  rep = await prisma.clientReport.findUniqueOrThrow({ where: { id: rep.id } });
  assert(rep.summaryBn.length > 10 && rep.summaryEn.length > 10, 'AI summary filled bn + en');
  assert((await inbox.listReports(CL)).every((r) => r.id !== rep.id) && !(await inbox.loadReport(CL, rep.id)), 'client cannot see the draft');
  await inbox.saveReport(AM, rep.id, { summaryBn: `${rep.summaryBn} (AM যাচাই)`, summaryEn: rep.summaryEn });
  await inbox.publishReport(AM, rep.id, true);
  assert((await inbox.loadReport(CL, rep.id))?.report.summaryBn.includes('AM যাচাই'), 'published: client sees the AM-edited summary');
  assert(!!(await prisma.notification.findFirst({ where: { userId: CL.id, kind: 'report.published', link: { contains: rep.id } } })), 'client notified in-app');
  assert(await fails(() => inbox.saveReport(AM, rep.id, { summaryBn: 'x', summaryEn: 'y' }), /read-only/), 'published report is read-only');
  assert(await fails(() => inbox.requestReport(AM, clientId, month), /published/), 'published report is not rebuilt');

  // ---- Telegram bot (dry run, no network)
  const code = await inbox.telegramCode(AM);
  const chat = { id: Number(`9${Date.now() % 1e9}`), type: 'private' };
  const say = (text: string) => handleTelegramUpdate({ message: { chat, from: { username: `e2e_${tag}` }, text } }, { dryRun: true });
  assert(/যুক্ত নয়/.test((await say('/inbox'))!), 'unlinked chat is refused');
  assert(/ভুল/.test((await say('/start deadbeef00'))!), 'wrong code refused');
  assert(/যুক্ত হয়েছে/.test((await say(`/start ${code}`))!), 'link with one-time code');
  assert(/ভুল/.test((await say(`/start ${code}`))!), 'code cannot be reused');
  await prisma.inboxThread.update({ where: { id: th.id }, data: { assigneeId: AM.id, status: 'open', lastInboundAt: new Date() } });
  const lst = (await say('/inbox'))!;
  assert(lst.includes('1.'), '/inbox lists open threads');
  const tl = await prisma.telegramLink.findUniqueOrThrow({ where: { userId: AM.id } });
  const idx = ((tl.state as { list: string[] }).list.indexOf(th.id)) + 1;
  assert(idx > 0, '/inbox includes my assigned thread');
  assert(/কিউ/.test((await say(`/r ${idx} টেলিগ্রাম থেকে উত্তর`))!), '/r queues a reply from Telegram');
  assert(!!(await prisma.inboxMessage.findFirst({ where: { threadId: th.id, body: 'টেলিগ্রাম থেকে উত্তর', authorId: AM.id } })), 'reply stored with the linked user as author');
  await drainInbox();
  assert(!tl.notify && /চালু|আসবে/.test((await say('/notify on'))!) && (await prisma.telegramLink.findUniqueOrThrow({ where: { userId: AM.id } })).notify, 'forwarding is off by default, opt-in via /notify on');
  await say('/unlink');
  assert(!(await prisma.telegramLink.findUnique({ where: { userId: AM.id } })), '/unlink removes the link');

  // cleanup the test account so it does not show up as a real inbox
  await prisma.channelAccount.update({ where: { id: acc.id }, data: { status: 'disconnected' } });
  console.log('\nE2E inbox: all checks passed');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
