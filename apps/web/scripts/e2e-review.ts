/**
 * Review + delivery acceptance check against the real DB and upload disk:
 * upload 2 files -> QA comment (timecode + drawing) -> changes -> v2 -> QA/internal/client approve
 * -> job advances stage by stage, approved hash recorded, files locked -> delivery link -> zip
 * extracted and SHA-256 matches -> revoke. Run: pnpm --filter @ams/web e2e:review
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prisma, transitionJob } from '@ams/db';
import type { Role } from '@ams/domain';
import * as review from '../lib/review';
import { zipChunks } from '../lib/zip';
import { resolveKey } from '../lib/storage';

const ORG = '00000000-0000-4000-8000-000000000001';

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}
async function fails(fn: () => Promise<unknown>) {
  try {
    await fn();
    return false;
  } catch {
    return true;
  }
}
async function actorWith(rbac: Role, extra: object = {}) {
  const u = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, deletedAt: null, ...(rbac === 'client' ? { clientId: { not: null } } : { clientId: null }), roles: { some: { role: { rbac } } } } });
  const roles = await prisma.userRole.findMany({ where: { userId: u.id }, include: { role: true } });
  return { id: u.id, orgId: ORG, roles: roles.map((r) => r.role.rbac as Role), clientId: u.clientId, ip: '10.0.0.5', ...extra };
}
const setState = (id: string, stage: string, status: string) => prisma.job.update({ where: { id }, data: { stage, status } });
const fakeVideo = (label: string) => new File([Buffer.concat([Buffer.from('\x00\x00\x00\x18ftypmp42'), Buffer.from(`${label} ${Date.now()} `.repeat(500))])], `${label}.mp4`, { type: 'video/mp4' });

async function main() {
  const tag = Date.now().toString(36);
  const PROD = await actorWith('producer');
  const QA = await actorWith('reviewer');
  const APP = await actorWith('approver');
  const ADMIN = await actorWith('admin');
  const CL = await actorWith('client');
  const job = await prisma.job.create({ data: { orgId: ORG, clientId: CL.clientId, code: `E2E-RV-${tag}`, title: `E2E review ${tag}`, stage: 'production', status: 'producing', createdBy: PROD.id } });

  assert(await fails(() => review.uploadVersion(CL as never, job.id, { title: 'x' }, fakeVideo('x'))), 'client cannot upload');
  const a1 = await review.uploadVersion(PROD as never, job.id, { title: 'ঈদ রিল ৩০সে' }, fakeVideo('reel'));
  const a2 = await review.uploadVersion(PROD as never, job.id, { title: 'Story 15s' }, fakeVideo('story'));
  assert(a1.n === 1 && a1.sha256 && a2.sha256, 'two files uploaded with SHA-256');
  assert(await fails(() => review.uploadVersion(PROD as never, job.id, { title: 'bad' }, new File(['x'], 'x.exe', { type: 'application/x-msdownload' }))), 'non-media rejected');

  await setState(job.id, 'review', 'qa'); // setup: production gates (script, tasks) tested elsewhere
  assert(await fails(() => review.uploadVersion(PROD as never, job.id, { assetId: a1.assetId }, fakeVideo('late'))), 'upload locked during review');
  const r1 = (await review.roundFor(QA as never, a1.id))!;
  assert(r1.kind === 'qa' && r1.status === 'open', 'QA round opened on first visit');
  assert((await review.roundFor(CL as never, a1.id)) === null, 'client does not see the QA round');
  assert(await fails(() => review.addComment(CL as never, r1.id, { body: 'x' })), 'client cannot comment on QA');
  await review.addComment(QA as never, r1.id, { body: 'লোগো বড় করুন', timecodeMs: 4200, x: 0.8, y: 0.1, drawing: [[[0.7, 0.05], [0.9, 0.05], [0.9, 0.2]]] });
  const c = await prisma.reviewComment.findFirstOrThrow({ where: { roundId: r1.id } });
  assert(c.timecodeMs === 4200 && Array.isArray(c.drawing), 'comment stores timecode + drawing');
  assert(await fails(() => review.decide(PROD as never, r1.id, 'approve')), 'producer cannot decide QA');
  await review.decide(QA as never, r1.id, 'changes');
  let j = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  assert(j.stage === 'review' && j.status === 'changes_requested' && j.revisionCount === 1, 'changes -> review.changes_requested, revision counted');

  const v2 = await review.uploadVersion(PROD as never, job.id, { assetId: a1.assetId, note: 'logo bigger' }, fakeVideo('reel-v2'));
  assert(v2.n === 2, 'v2 uploaded after changes');
  await transitionJob(prisma, job.id, 'rework.started', PROD);
  await setState(job.id, 'review', 'qa');
  assert(await fails(async () => review.decide(QA as never, (await review.roundFor(QA as never, a1.id))!.id, 'approve')), 'old version cannot be decided');

  for (const v of [v2, a2]) await review.decide(QA as never, (await review.roundFor(QA as never, v.id))!.id, 'approve');
  j = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  assert(j.status === 'internal_review', `all QA approved -> internal_review (${j.stage}.${j.status})`);

  const ri = (await review.roundFor(APP as never, v2.id))!;
  await review.decide(APP as never, ri.id, 'approve');
  j = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  assert(j.status === 'internal_review', 'one of two approved: job waits');
  await review.decide(APP as never, (await review.roundFor(APP as never, a2.id))!.id, 'approve');
  j = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  assert(j.status === 'client_review' && j.approvedSha256, 'internal approved -> client_review, bundle hash set');
  const nClient = await prisma.notification.count({ where: { userId: CL.id, kind: 'review.client', link: { contains: job.id } } });
  assert(nClient > 0, 'client notified in-app');

  const rc1 = (await review.roundFor(CL as never, v2.id))!;
  assert(rc1.kind === 'client', 'client round opened for client');
  assert(await fails(() => review.decide(ADMIN as never, rc1.id, 'approve')), 'admin cannot approve for the client');
  await review.addComment(CL as never, rc1.id, { body: 'দারুণ!', timecodeMs: 1000 });
  for (const v of [v2, a2]) await review.decide(CL as never, (await review.roundFor(CL as never, v.id))!.id, 'approve');
  j = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  assert(j.stage === 'publish' && j.status === 'scheduled', 'client approved -> publish.scheduled');
  assert(await fails(() => review.uploadVersion(PROD as never, job.id, { assetId: a1.assetId }, fakeVideo('after'))), 'files locked after client approval');

  // delivery
  assert(await fails(() => review.createDelivery(CL as never, job.id, { name: 'x', versionIds: [v2.id], days: 7 })), 'client cannot create delivery link');
  const { pack, token } = await review.createDelivery(PROD as never, job.id, { name: `${job.code} final`, versionIds: [v2.id, a2.id], days: 0 });
  assert(!JSON.stringify(pack).includes(token), 'only the token hash is stored');
  assert(pack.expiresAt.getTime() - Date.now() < 1.01 * 86_400_000, 'days clamped to at least 1');
  const d = (await review.openDelivery(token))!;
  assert(d.files.length === 2, 'delivery opens with 2 files');
  const dir = mkdtempSync(path.join(tmpdir(), 'ams-zip-'));
  const zipPath = path.join(dir, 'pack.zip');
  const parts: Uint8Array[] = [];
  for await (const ch of zipChunks(d.files.map((f) => ({ name: f.name, path: resolveKey(f.key) })))) parts.push(ch);
  writeFileSync(zipPath, Buffer.concat(parts));
  // .NET reader honours the UTF-8 flag (Windows bsdtar cannot write Bangla names to the console codepage)
  execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${dir}' -Force`]);
  const out = readdirSync(dir).filter((n) => n !== 'pack.zip');
  assert(out.length === 2 && out.some((n) => n.startsWith('ঈদ রিল')), `zip extracts with Bangla names (${out.join(', ')})`);
  for (const f of d.files) {
    const sha = createHash('sha256').update(readFileSync(path.join(dir, f.name))).digest('hex');
    assert(sha === f.sha256, `zip content matches SHA-256 for ${f.name}`);
  }
  await review.revokeDelivery(PROD as never, pack.id);
  assert((await review.openDelivery(token)) === null, 'revoked link stops working');
  assert((await review.openDelivery('not-a-real-token-123456789')) === null, 'unknown token rejected');

  console.log('\nREVIEW E2E PASSED');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
