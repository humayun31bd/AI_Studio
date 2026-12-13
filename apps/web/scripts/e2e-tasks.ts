/**
 * Task loop 2a acceptance check against the real DB:
 * producer assigns a slot -> creator accepts (task becomes theirs) -> start -> submit report
 * -> Report To asks rework -> resubmit -> verify with rating -> close; user rating recomputed.
 * Needs a job with open tasks (run e2e:stage1 first). Run: pnpm --filter @ams/web e2e:tasks
 */
import { prisma } from '@ams/db';
import type { Role } from '@ams/domain';
import * as svc from '../lib/services';
import * as tasks from '../lib/tasks';

const ORG = '00000000-0000-4000-8000-000000000001';
const AM = { id: '00000000-0000-4000-8000-000000000401', orgId: ORG, roles: ['account_manager' as const], ip: '10.0.0.6' };

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function actorFor(id: string) {
  const roles = await prisma.userRole.findMany({ where: { userId: id }, include: { role: true } });
  return { id, orgId: ORG, roles: roles.map((r) => r.role.rbac as Role), ip: '10.0.0.7' };
}

async function expectFail(fn: () => Promise<unknown>) {
  try {
    await fn();
    return false;
  } catch {
    return true;
  }
}

async function main() {
  const startedAt = new Date();
  const task = await prisma.task.findFirst({ where: { orgId: ORG, status: 'unassigned' }, include: { assignments: true }, orderBy: { createdAt: 'desc' } });
  assert(task, 'found an unassigned task');
  const slot = task.assignments.find((a) => a.status === 'open')!;
  const creator = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, clientId: null, authorId: null, id: { not: AM.id }, roles: { some: { role: { key: 'writer' } } } } });
  const C = await actorFor(creator.id);

  await svc.assignSlot(AM, slot.id, creator.id);
  await svc.respondAssignment(C, slot.id, true);
  let t = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
  assert(t.status === 'accepted', `slot accept claims task (status ${t.status})`);
  assert(t.reportToId, `report to set (${t.reportToId})`);
  const V = await actorFor(t.reportToId);

  assert(await expectFail(() => tasks.startTask(V.id === C.id ? AM : V, task.id)), 'non-assignee cannot start');
  await tasks.startTask(C, task.id);
  assert(await expectFail(() => tasks.submitTask(C, task.id, { report: '' })), 'empty report rejected');
  await tasks.submitTask(C, task.id, { report: 'স্ক্রিপ্ট ও ভয়েস শেষ', hours: '3.5', links: ['https://example.com/v1'] });
  t = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
  assert(t.status === 'submitted', 'submitted');

  assert(await expectFail(() => tasks.verifyTask(V, task.id, { decision: 'rework' })), 'rework needs a comment');
  assert(await expectFail(() => tasks.verifyTask(V, task.id, { decision: 'verify' })), 'verify needs a rating');
  const noRating = await prisma.taskRating.count({ where: { taskId: task.id } });
  assert(noRating === 0, 'failed verify wrote no rating');
  await tasks.verifyTask(V, task.id, { decision: 'rework', comment: 'হুক আরও ছোট করুন' });
  t = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
  assert(t.status === 'rework' && t.reworkCount === 1, 'rework, count 1');

  await tasks.startTask(C, task.id);
  await tasks.submitTask(C, task.id, { report: 'হুক ঠিক করা হয়েছে', hours: '1' }, [new File(['hello reel v2'], 'রিল v2.txt', { type: 'text/plain' })]);
  const sub2 = await prisma.taskSubmission.findFirstOrThrow({ where: { taskId: task.id, n: 2 } });
  const fileRef = (sub2.outputRefs as { kind?: string; key: string; sha256: string }[]).find((r) => r.kind === 'file');
  assert(fileRef, 'file stored with submission');
  const { openUpload } = await import('../lib/storage');
  const f = await openUpload(fileRef.key);
  f.stream.destroy();
  assert(f.size === 13, `file on disk (${fileRef.key})`);
  const { resolveKey } = await import('../lib/storage');
  assert(await expectFail(async () => resolveKey('../../etc/passwd')), 'path traversal refused');
  await tasks.verifyTask(V, task.id, { decision: 'verify', quality: 5, timeliness: 4, communication: 4, comment: 'ভালো' });
  t = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
  assert(t.status === 'verified' && t.verifiedBy === V.id, 'verified by Report To');
  await tasks.closeTask(V, task.id);
  t = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
  assert(t.status === 'closed', 'closed');

  const subs = await prisma.taskSubmission.count({ where: { taskId: task.id } });
  assert(subs === 2, '2 submissions recorded');
  const u = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
  assert(u.rating !== null, `creator rating recomputed: ${u.rating}`);
  const audits = await prisma.auditLog.count({ where: { entityId: task.id } });
  assert(audits >= 8, `task audit rows ${audits}`);
  const notes = await prisma.notification.count({ where: { userId: creator.id, kind: 'task.slot_assigned', createdAt: { gte: startedAt } } });
  assert(notes >= 1, 'in-app notification on slot assign');
  const { serverStatus } = await import('../lib/server-status');
  const st = await serverStatus();
  assert(st.memory.total > 0 && st.cpu.cores > 0, `server status: cpu ${st.cpu.pct}%, ram ${st.memory.pct}%, disk ${st.disk?.pct}%, db ${st.db.bytes} B, uploads ${st.uploads.files}`);
  console.log('TASK LOOP E2E PASSED');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit();
  });
