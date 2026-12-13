import { createHash, randomBytes } from 'node:crypto';
import { prisma, transitionJob, writeAudit, type TxActor } from '@ams/db';
import {
  allApproved,
  approvalEvent,
  canComment,
  canDecide,
  canUploadVersion,
  decisionReasons,
  deliveryDays,
  roundKindFor,
  type Actor,
  type ReviewKind,
} from '@ams/domain';
import { z } from 'zod';
import { saveUpload } from './storage';
import { notify } from './notify';

type A = Actor & TxActor;

const UPLOADERS = ['producer', 'creator', 'account_manager', 'admin'];
const isStaff = (a: Actor) => !a.clientId && !a.roles.every((r) => r === 'client' || r === 'author');

export const jobState = (j: { stage: string; status: string }) => (j.stage === 'any' ? j.status : `${j.stage}.${j.status}`);

/** Load a job the actor may see (clients only their own). */
export async function loadReviewJob(actor: A, jobId: string) {
  const job = await prisma.job.findFirst({ where: { id: jobId, orgId: actor.orgId, ...(actor.clientId ? { clientId: actor.clientId } : {}) } });
  if (!job) throw new Error('job not found');
  if (!actor.clientId && !isStaff(actor)) throw new Error('not allowed');
  const assets = await prisma.asset.findMany({ where: { orgId: actor.orgId, jobId }, include: { versions: { orderBy: { n: 'desc' } } }, orderBy: { createdAt: 'asc' } });
  const versionIds = assets.flatMap((a) => a.versions.map((v) => v.id));
  const rounds = versionIds.length ? await prisma.reviewRound.findMany({ where: { orgId: actor.orgId, assetVersionId: { in: versionIds } }, orderBy: { createdAt: 'asc' } }) : [];
  const deliverables = job.briefId ? await prisma.briefDeliverable.findMany({ where: { briefId: job.briefId } }) : [];
  return { job, state: jobState(job), kind: roundKindFor(jobState(job)), assets, rounds, deliverables };
}

/* --------------------------------------------------------------- versions */

const UploadInput = z.object({
  assetId: z.string().uuid().optional().nullable(),
  title: z.string().trim().max(200).optional().nullable(),
  deliverableId: z.string().uuid().optional().nullable(),
  note: z.string().trim().max(2000).optional().nullable(),
});

/** Upload a new version (new asset when assetId is empty). Files are immutable on disk. */
export async function uploadVersion(actor: A, jobId: string, raw: z.input<typeof UploadInput>, file: File) {
  if (actor.clientId || !actor.roles.some((r) => UPLOADERS.includes(r))) throw new Error('not allowed');
  const i = UploadInput.parse(raw);
  const job = await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: actor.orgId } });
  const st = jobState(job);
  if (!canUploadVersion(st)) throw new Error(`files are locked while the job is in ${st}`);
  if (!/^(video|image|audio)\/|^application\/pdf$/.test(file.type)) throw new Error(`${file.name}: video, image, audio or PDF only`);
  let asset = i.assetId ? await prisma.asset.findFirstOrThrow({ where: { id: i.assetId, orgId: actor.orgId, jobId } }) : null;
  if (!asset && !i.title) throw new Error('title required for a new asset');
  const stored = await saveUpload(actor.orgId, file);
  return prisma.$transaction(async (tx) => {
    if (!asset) {
      asset = await tx.asset.create({ data: { orgId: actor.orgId, jobId, deliverableId: i.deliverableId ?? null, kind: file.type.split('/')[0]!, title: i.title! } });
    }
    const last = await tx.assetVersion.findFirst({ where: { assetId: asset.id }, orderBy: { n: 'desc' } });
    const v = await tx.assetVersion.create({
      data: {
        orgId: actor.orgId,
        assetId: asset.id,
        n: (last?.n ?? 0) + 1,
        storageKey: stored.key,
        mime: stored.type,
        size: BigInt(stored.size),
        sha256: stored.sha256,
        note: i.note ?? null,
        createdBy: actor.id,
      },
    });
    await tx.asset.update({ where: { id: asset.id }, data: { currentVersionId: v.id } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'asset_version', entityId: v.id, action: 'upload', after: { assetId: asset.id, n: v.n, sha256: v.sha256, name: file.name }, ip: actor.ip });
    return v;
  });
}

/** Video length/size the browser measured (optional metadata). */
export async function setVersionMeta(actor: A, versionId: string, meta: { durationS?: number; width?: number; height?: number }) {
  if (actor.clientId) return;
  const v = await prisma.assetVersion.findFirst({ where: { id: versionId, orgId: actor.orgId } });
  if (!v || v.durationS) return;
  await prisma.assetVersion.update({
    where: { id: v.id },
    data: { durationS: meta.durationS && meta.durationS > 0 && meta.durationS < 86_400 ? meta.durationS : undefined, width: meta.width || undefined, height: meta.height || undefined },
  });
}

/* ----------------------------------------------------------------- rounds */

/** The open round for this version in the job's current review stage; created on first visit. */
export async function roundFor(actor: A, versionId: string) {
  const v = await prisma.assetVersion.findFirstOrThrow({ where: { id: versionId, orgId: actor.orgId }, include: { asset: true } });
  const { job, kind } = await loadReviewJob(actor, v.asset.jobId);
  const isCurrent = v.asset.currentVersionId === v.id;
  if (kind && isCurrent && (!actor.clientId || kind === 'client')) {
    const existing = await prisma.reviewRound.findFirst({ where: { orgId: actor.orgId, assetVersionId: v.id, kind }, orderBy: { createdAt: 'desc' } });
    if (existing && existing.decision !== 'changes') return existing;
    const siblings = await prisma.assetVersion.findMany({ where: { assetId: v.assetId }, select: { id: true } });
    const prev = await prisma.reviewRound.count({ where: { orgId: actor.orgId, kind, assetVersionId: { in: siblings.map((s) => s.id) } } });
    return prisma.reviewRound.create({ data: { orgId: actor.orgId, jobId: job.id, kind, roundNo: prev + 1, assetVersionId: v.id } });
  }
  // read-only: last round of this version that the actor may see
  return prisma.reviewRound.findFirst({ where: { orgId: actor.orgId, assetVersionId: v.id, ...(actor.clientId ? { kind: 'client' } : {}) }, orderBy: { createdAt: 'desc' } });
}

async function loadRound(actor: A, roundId: string) {
  const round = await prisma.reviewRound.findFirstOrThrow({ where: { id: roundId, orgId: actor.orgId } });
  const v = await prisma.assetVersion.findFirstOrThrow({ where: { id: round.assetVersionId!, orgId: actor.orgId }, include: { asset: true } });
  const job = await prisma.job.findFirstOrThrow({ where: { id: v.asset.jobId, orgId: actor.orgId, ...(actor.clientId ? { clientId: actor.clientId } : {}) } });
  if (actor.clientId && round.kind !== 'client') throw new Error('not allowed');
  return { round, version: v, job };
}

const CommentInput = z.object({
  body: z.string().trim().min(1).max(4000),
  timecodeMs: z.number().int().min(0).max(86_400_000).optional().nullable(),
  x: z.number().min(0).max(1).optional().nullable(),
  y: z.number().min(0).max(1).optional().nullable(),
  drawing: z.array(z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).max(2000)).max(50).optional().nullable(),
  parentId: z.string().uuid().optional().nullable(),
});
export type CommentInputT = z.input<typeof CommentInput>;

export async function addComment(actor: A, roundId: string, raw: CommentInputT) {
  const i = CommentInput.parse(raw);
  const { round, job } = await loadRound(actor, roundId);
  if (round.status !== 'open') throw new Error('this round is closed');
  if (!canComment(round.kind as ReviewKind, actor.roles)) throw new Error('not allowed');
  const c = await prisma.reviewComment.create({
    data: {
      orgId: actor.orgId,
      roundId,
      authorId: actor.id,
      body: i.body,
      timecodeMs: i.parentId ? null : i.timecodeMs ?? null,
      x: i.x ?? null,
      y: i.y ?? null,
      drawing: i.drawing ?? undefined,
      parentId: i.parentId ?? null,
    },
  });
  if (actor.clientId) await notify(prisma, { orgId: actor.orgId, userId: job.createdBy, kind: 'review.comment', bn: `ক্লায়েন্ট মন্তব্য: ${job.code}`, en: `Client comment: ${job.code}`, link: `/studio/jobs/${job.id}/review` });
  return c;
}

export async function setResolved(actor: A, commentId: string, resolved: boolean) {
  const c = await prisma.reviewComment.findFirstOrThrow({ where: { id: commentId, orgId: actor.orgId } });
  await loadRound(actor, c.roundId);
  if (actor.clientId && c.authorId !== actor.id) throw new Error('not allowed');
  return prisma.reviewComment.update({ where: { id: c.id }, data: { resolved } });
}

/** Combined hash of every current version: what the approver signed off. */
async function bundleHash(orgId: string, jobId: string) {
  const assets = await prisma.asset.findMany({ where: { orgId, jobId }, orderBy: { id: 'asc' } });
  const versions = await prisma.assetVersion.findMany({ where: { id: { in: assets.map((a) => a.currentVersionId!).filter(Boolean) } } });
  const parts = assets.map((a) => `${a.id}:${versions.find((v) => v.id === a.currentVersionId)?.sha256 ?? ''}`);
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}

/**
 * Approve or request changes. When the last current version of the job is approved in
 * this stage, the job moves on (QA -> internal -> client -> publish). Changes send it back.
 */
export async function decide(actor: A, roundId: string, decision: 'approve' | 'changes', note?: string) {
  const { round, version, job } = await loadRound(actor, roundId);
  const kind = round.kind as ReviewKind;
  if (round.status !== 'open') throw new Error('already decided');
  if (roundKindFor(jobState(job)) !== kind) throw new Error('the job is no longer in this review stage');
  if (version.asset.currentVersionId !== version.id) throw new Error('a newer version exists');
  if (!canDecide(kind, actor.roles)) throw new Error(kind === 'client' ? 'only the client can approve' : 'your role cannot decide this review');
  const open = await prisma.reviewComment.count({ where: { roundId, resolved: false, parentId: null } });
  const reasons = decisionReasons(decision, open, note);
  if (reasons.length) throw new Error(reasons.join('; '));

  const save = () =>
    prisma.reviewRound.update({ where: { id: round.id }, data: { status: 'closed', decision, decidedBy: actor.id, decidedAt: new Date(), note: note?.trim() || null } });
  const link = (area: string) => `/${area}/jobs/${job.id}/review`;

  if (decision === 'changes') {
    await transitionJob(prisma, job.id, 'changes_requested', actor);
    await save();
    await notify(prisma, { orgId: actor.orgId, userId: version.createdBy, kind: 'review.changes', bn: `পরিবর্তন চাওয়া হয়েছে: ${job.code} ${version.asset.title}`, en: `Changes requested: ${job.code} ${version.asset.title}`, link: link('studio') });
    if (job.createdBy !== version.createdBy) await notify(prisma, { orgId: actor.orgId, userId: job.createdBy, kind: 'review.changes', bn: `পরিবর্তন চাওয়া হয়েছে: ${job.code}`, en: `Changes requested: ${job.code}`, link: link('studio') });
    return { advanced: false, decision };
  }

  const assets = await prisma.asset.findMany({ where: { orgId: actor.orgId, jobId: job.id } });
  const approvedRounds = await prisma.reviewRound.findMany({
    where: { orgId: actor.orgId, kind, decision: 'approve', assetVersionId: { in: assets.map((a) => a.currentVersionId!).filter(Boolean) } },
  });
  const ids = new Set(approvedRounds.map((r) => r.assetVersionId!));
  ids.add(version.id);
  if (!allApproved(assets, ids)) {
    await save();
    return { advanced: false, decision };
  }
  if (kind !== 'qa') await prisma.job.update({ where: { id: job.id }, data: { approvedSha256: await bundleHash(actor.orgId, job.id) } });
  const ev = approvalEvent(kind, job.internal);
  await transitionJob(prisma, job.id, ev, actor);
  await save();
  if (ev === 'internal.approved') {
    const clients = await prisma.user.findMany({ where: { orgId: actor.orgId, clientId: job.clientId, deletedAt: null }, select: { id: true } });
    for (const u of clients) await notify(prisma, { orgId: actor.orgId, userId: u.id, kind: 'review.client', bn: `আপনার অনুমোদনের অপেক্ষায়: ${job.title}`, en: `Ready for your approval: ${job.title}`, link: link('portal') });
  }
  await notify(prisma, { orgId: actor.orgId, userId: job.createdBy, kind: 'review.approved', bn: `অনুমোদিত (${kind}): ${job.code}`, en: `Approved (${kind}): ${job.code}`, link: link('studio') });
  return { advanced: true, decision, event: ev };
}

/* --------------------------------------------------------------- delivery */

const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');

/** Expiring client download link. Returns the raw token once; only its hash is stored. */
export async function createDelivery(actor: A, jobId: string, raw: { name: string; versionIds: string[]; days: unknown }) {
  if (!isStaff(actor) || actor.clientId) throw new Error('not allowed');
  const job = await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: actor.orgId } });
  const name = z.string().trim().min(1).max(200).parse(raw.name);
  const ids = z.array(z.string().uuid()).min(1).max(200).parse([...new Set(raw.versionIds)]);
  const versions = await prisma.assetVersion.findMany({ where: { id: { in: ids }, orgId: actor.orgId, asset: { jobId: job.id } } });
  if (versions.length !== ids.length) throw new Error('a file does not belong to this job');
  const token = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + deliveryDays(raw.days) * 86_400_000);
  const pack = await prisma.deliveryPack.create({ data: { orgId: actor.orgId, jobId: job.id, name, tokenHash: tokenHash(token), versionIds: ids, expiresAt, createdBy: actor.id } });
  await writeAudit(prisma, { orgId: actor.orgId, actorId: actor.id, entity: 'delivery_pack', entityId: pack.id, action: 'create', after: { files: ids.length, expiresAt }, ip: actor.ip });
  return { pack, token };
}

export async function revokeDelivery(actor: A, packId: string) {
  if (actor.clientId) throw new Error('not allowed');
  const p = await prisma.deliveryPack.findFirstOrThrow({ where: { id: packId, orgId: actor.orgId } });
  await prisma.deliveryPack.update({ where: { id: p.id }, data: { revokedAt: new Date() } });
  await writeAudit(prisma, { orgId: actor.orgId, actorId: actor.id, entity: 'delivery_pack', entityId: p.id, action: 'revoke', ip: actor.ip });
}

/** Public: resolve a token to a valid pack and its files (null when expired/revoked/unknown). */
export async function openDelivery(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const pack = await prisma.deliveryPack.findUnique({ where: { tokenHash: tokenHash(token) } });
  if (!pack || pack.revokedAt || pack.expiresAt < new Date()) return null;
  const versions = await prisma.assetVersion.findMany({ where: { id: { in: pack.versionIds }, orgId: pack.orgId }, include: { asset: true } });
  const job = await prisma.job.findUniqueOrThrow({ where: { id: pack.jobId } });
  const files = versions.map((v) => {
    const ext = v.storageKey.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? '';
    return { id: v.id, name: `${v.asset.title} v${v.n}${ext}`, key: v.storageKey, mime: v.mime, size: Number(v.size), sha256: v.sha256 };
  });
  return { pack, job, files };
}

export async function countDownload(packId: string) {
  await prisma.deliveryPack.update({ where: { id: packId }, data: { downloadCount: { increment: 1 }, lastDownloadAt: new Date() } });
}
