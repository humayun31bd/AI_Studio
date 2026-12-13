/**
 * Social core acceptance check against the real DB, using the "test" channel (no network calls):
 * add 2 test accounts -> compose -> submit -> AM approves -> client asks changes -> resubmit -> client approves
 * -> locked -> schedule -> worker dispatch -> publish (one #flaky retry) -> published -> metrics pulled.
 * Second post with #fail on one target ends partially_published, retry path checked.
 * Needs seed data (run e2e:stage1 first). Run: pnpm --filter @ams/web e2e:social
 */
import { prisma } from '@ams/db';
import type { Role } from '@ams/domain';
import * as social from '../lib/social';
import * as integ from '../lib/integrations';
import { dispatchDuePosts, publishPublication, scheduleMetrics, pullMetrics } from '../../worker/src/social';

const ORG = '00000000-0000-4000-8000-000000000001';
const AM = { id: '00000000-0000-4000-8000-000000000401', orgId: ORG, roles: ['account_manager' as const], ip: '10.0.0.6' };

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}
async function expectFail(fn: () => Promise<unknown>) {
  try {
    await fn();
    return false;
  } catch {
    return true;
  }
}

/** Run publish like the queue does: rethrow = retry. */
async function drain(postId: string) {
  for (let round = 0; round < 6; round++) {
    const pubs = await prisma.publication.findMany({ where: { postId, status: 'publishing' } });
    if (!pubs.length) return;
    for (const p of pubs) await publishPublication(p.id).catch((e) => console.log(`      retry after: ${(e as Error).message}`));
  }
}

async function main() {
  const clientUser = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, clientId: { not: null }, deletedAt: null } });
  const clientId = clientUser.clientId!;
  const roles = await prisma.userRole.findMany({ where: { userId: clientUser.id }, include: { role: true } });
  const CL = { id: clientUser.id, orgId: ORG, roles: roles.map((r) => r.role.rbac as Role), clientId, ip: '10.0.0.9' };
  const tag = Date.now().toString(36);

  await social.addManualAccount(AM, { clientId, provider: 'test', externalId: `e2e-a-${tag}`, name: `E2E Page A ${tag}` });
  await social.addManualAccount(AM, { clientId, provider: 'test', externalId: `e2e-b-${tag}`, name: `E2E Page B ${tag}` });
  const accs = await prisma.channelAccount.findMany({ where: { orgId: ORG, externalId: { in: [`e2e-a-${tag}`, `e2e-b-${tag}`] } }, orderBy: { externalId: 'asc' } });
  assert(accs.length === 2 && accs.every((a) => a.tokensEnc && !a.tokensEnc.includes('test')), 'two test accounts, tokens encrypted');

  assert(await expectFail(() => social.savePost(AM, null, { clientId, name: 'x', accountIds: ['00000000-0000-4000-8000-00000000dead'] })), 'foreign account rejected');
  let post = await social.savePost(AM, null, {
    clientId,
    name: `E2E ঈদ অফার ${tag}`,
    text: 'ঈদ মোবারক! বিশেষ ছাড় #eid #flaky',
    accountIds: accs.map((a) => a.id),
    overrides: { [accs[1]!.id]: { text: 'Page B caption #flaky' } },
  });
  assert(post.status === 'draft', 'draft created');
  await social.postEvent(AM, post.id, 'submit');
  await social.postEvent(AM, post.id, 'approve');
  let p = await prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } });
  assert(p.status === 'client_review', 'AM approve -> client_review');

  assert(await expectFail(() => social.postEvent(CL, post.id, 'request_changes', {})), 'client change request needs comment');
  await social.postEvent(CL, post.id, 'request_changes', { comment: 'দাম যোগ করুন' });
  p = await prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } });
  assert(p.status === 'changes_requested', 'client requested changes');
  post = await social.savePost(AM, post.id, {
    clientId,
    name: p.name,
    text: 'ঈদ মোবারক! মাত্র ৯৯৯ টাকা #eid #flaky',
    accountIds: accs.map((a) => a.id),
    overrides: { [accs[1]!.id]: { text: 'Page B: only 999 Tk #flaky' } },
  });
  await social.postEvent(AM, post.id, 'submit');
  await social.postEvent(AM, post.id, 'approve');
  await social.postEvent(CL, post.id, 'client_approve');
  p = await prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } });
  assert(p.status === 'approved' && p.approvedHash, 'client approved, content hash locked');
  assert(await expectFail(() => social.savePost(AM, post.id, { clientId, name: p.name, text: 'sneaky edit', accountIds: accs.map((a) => a.id) })), 'approved post cannot be edited');

  const at = new Date(Date.now() + 60_000);
  await social.postEvent(AM, post.id, 'schedule', { scheduledAt: at });
  const r = await dispatchDuePosts(new Date(at.getTime() + 60_000));
  assert(r.jobs >= 2, `worker dispatched ${r.jobs} publish jobs`);
  await drain(post.id);
  const pubs = await prisma.publication.findMany({ where: { postId: post.id } });
  assert(pubs.every((x) => x.status === 'published' && x.externalPostId), 'both targets published after a flaky retry');
  assert(pubs.every((x) => x.attempts === 2), `each target took 2 attempts (${pubs.map((x) => x.attempts).join(',')})`);
  p = await prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } });
  assert(p.status === 'published', 'post published');
  const notes = await prisma.notification.count({ where: { orgId: ORG, kind: 'post.published', link: { contains: post.id } } });
  assert(notes > 0, 'published notification sent');

  await scheduleMetrics();
  for (const x of pubs) await pullMetrics(x.id);
  const snaps = await prisma.metricSnapshot.count({ where: { publicationId: { in: pubs.map((x) => x.id) } } });
  assert(snaps === 2, 'metrics snapshots stored');

  // partial failure + retry
  const bad = await social.savePost(AM, null, {
    clientId,
    name: `E2E partial ${tag}`,
    text: 'normal caption',
    needsClientApproval: false,
    accountIds: accs.map((a) => a.id),
    overrides: { [accs[1]!.id]: { text: 'this one breaks #fail' } },
  });
  await social.postEvent(AM, bad.id, 'submit');
  await social.postEvent(AM, bad.id, 'approve');
  await social.postEvent(AM, bad.id, 'schedule', { scheduledAt: at });
  await dispatchDuePosts(new Date(at.getTime() + 60_000));
  await drain(bad.id);
  p = await prisma.socialPost.findUniqueOrThrow({ where: { id: bad.id } });
  assert(p.status === 'partially_published', `#fail target -> partially_published (${p.status})`);
  const failed = await prisma.publication.findFirstOrThrow({ where: { postId: bad.id, status: 'failed' } });
  assert(failed.attempts === 1 && failed.lastError?.includes('#fail'), 'permanent error not retried, error saved');
  await social.postEvent(AM, bad.id, 'retry');
  p = await prisma.socialPost.findUniqueOrThrow({ where: { id: bad.id } });
  const ok = await prisma.publication.count({ where: { postId: bad.id, status: 'published' } });
  assert(p.status === 'scheduled' && ok === 1, 'retry reschedules only the failed target, published one kept');

  // admin settings: save encrypted, override env, keep secret on empty, audit without values, clear
  const ADMIN_U = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, roles: { some: { role: { rbac: 'admin' } } } } });
  const ADMIN = { id: ADMIN_U.id, orgId: ORG, roles: ['admin' as const], ip: '10.0.0.1' };
  assert(await expectFail(() => integ.saveSettings(AM as never, { META_APP_ID: 'x' }, [])), 'non-admin cannot change settings');
  await integ.saveSettings(ADMIN as never, { META_APP_ID: '1111', META_APP_SECRET: 'topsecret-e2e-9999', META_GRAPH_VERSION: 'v23.0' }, []);
  const row = await prisma.integrationSetting.findUniqueOrThrow({ where: { key: 'META_APP_SECRET' } });
  assert(!row.valueEnc.includes('topsecret'), 'secret stored encrypted');
  assert(process.env.META_APP_SECRET === 'topsecret-e2e-9999', 'saved value active without restart');
  await integ.saveSettings(ADMIN as never, { META_APP_ID: '2222', META_APP_SECRET: '' }, []);
  assert(process.env.META_APP_SECRET === 'topsecret-e2e-9999' && process.env.META_APP_ID === '2222', 'empty secret keeps old value');
  const view = await integ.settingsView();
  assert(view.find((x) => x.key === 'META_APP_SECRET')!.display.endsWith('9999') && !view.find((x) => x.key === 'META_APP_SECRET')!.display.includes('topsecret'), 'secret masked in view');
  const aud = await prisma.auditLog.findFirstOrThrow({ where: { orgId: ORG, entity: 'integration_settings' }, orderBy: { createdAt: 'desc' } });
  assert(!JSON.stringify(aud.after).includes('topsecret'), 'audit lists keys, not values');
  assert(await expectFail(() => integ.saveSettings(ADMIN as never, { META_GRAPH_VERSION: 'latest' }, [])), 'bad graph version rejected');
  await integ.saveSettings(ADMIN as never, {}, ['META_APP_ID', 'META_APP_SECRET', 'META_GRAPH_VERSION']);
  assert(!(await prisma.integrationSetting.findUnique({ where: { key: 'META_APP_SECRET' } })), 'cleared settings removed');

  console.log('\nSOCIAL E2E PASSED');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
