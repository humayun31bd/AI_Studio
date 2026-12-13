import {
  transition as pureTransition,
  jobMachine,
  taskMachine,
  publicationMachine,
  invoiceMachine,
  proposalMachine,
  proofMachine,
  orderMachine,
  postMachine,
  splitJobState,
  type EngineActor,
  type JobState,
  type JobEvent,
  type JobGateCtx,
  type MachineDef,
} from '@ams/domain';
import type { Prisma, PrismaClient } from '@prisma/client';
import { emitEvent, writeAudit } from './audit';

export interface TxActor extends EngineActor {
  orgId: string;
  ip?: string | null;
}

/**
 * The single entry point for status changes (CLAUDE.md rule 1).
 * Loads the row scoped by org, runs the pure transition (edge + role + gate),
 * persists the new status, writes audit_log and an outbox event, all in one DB transaction.
 */
export async function transitionJob(
  db: PrismaClient,
  jobId: string,
  event: JobEvent,
  actor: TxActor,
  buildCtx?: (tx: Prisma.TransactionClient, job: { id: string; stage: string; status: string }) => Promise<JobGateCtx>,
) {
  return db.$transaction(async (tx) => {
    const job = await tx.job.findFirstOrThrow({ where: { id: jobId, orgId: actor.orgId } });
    const state = (job.stage === 'any' ? job.status : `${job.stage}.${job.status}`) as JobState;
    const ctx = buildCtx ? await buildCtx(tx, job) : await defaultJobCtx(tx, job.id, actor.orgId);
    ctx.previousState ??= (job.previousState as JobState | null) ?? undefined;
    const r = pureTransition(jobMachine, state, event, actor, ctx);
    const { stage, status } = splitJobState(r.to);
    const after = await tx.job.update({
      where: { id: job.id },
      data: {
        stage,
        status,
        previousState: event === 'hold' ? state : event === 'resume' ? null : job.previousState,
        revisionCount: event === 'changes_requested' ? { increment: 1 } : undefined,
      },
    });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'job', entityId: job.id, action: `transition:${event}`, before: { stage: job.stage, status: job.status }, after: { stage, status }, ip: actor.ip });
    await emitEvent(tx, { orgId: actor.orgId, type: `job.${event}`, entity: 'job', entityId: job.id, payload: { from: state, to: r.to, actorId: actor.id } });
    return after;
  });
}

/** Gate context computed from the DB for a job. */
export async function defaultJobCtx(tx: Prisma.TransactionClient, jobId: string, orgId: string): Promise<JobGateCtx> {
  const job = await tx.job.findFirstOrThrow({ where: { id: jobId, orgId } });
  const brief = job.briefId ? await tx.brief.findFirst({ where: { id: job.briefId, orgId }, include: { deliverables: true, quotes: { orderBy: { version: 'desc' }, take: 1 } } }) : null;
  const missing: string[] = [];
  if (brief) {
    if (!brief.objective) missing.push('objective');
    if (!brief.deadline) missing.push('deadline');
    if (!brief.languages.length) missing.push('languages');
    if (!brief.channels.length) missing.push('channels');
    if (!brief.deliverables.length) missing.push('deliverables');
  }
  const aiQ = (brief?.aiQuestions as { questions?: { answered?: boolean; waived?: boolean }[] } | null)?.questions ?? [];
  const openQuestions = aiQ.filter((q) => !q.answered && !q.waived).length;
  const assignments = await tx.taskAssignment.findMany({ where: { orgId, task: { jobId }, required: true } });
  const milestones = await tx.milestone.count({ where: { orgId, jobId } });
  const tasksUnverified = await tx.task.count({ where: { orgId, jobId, status: { in: ['submitted'] } } });
  const assets = await tx.asset.findMany({ where: { orgId, jobId } });
  const deliverableIds = brief?.deliverables.map((d) => d.id) ?? [];
  const withAsset = deliverableIds.filter((d) => assets.some((a) => a.deliverableId === d && a.currentVersionId)).length;
  const scripts = await tx.script.findMany({ where: { orgId, jobId } });
  const pubs = await tx.publication.findMany({ where: { orgId, jobId } });
  const publishedDeliverables = deliverableIds.filter((d) =>
    assets.some((a) => a.deliverableId === d && pubs.some((p) => p.status === 'published' && p.assetVersionId === a.currentVersionId)),
  ).length;
  const invoices = await tx.invoice.findMany({ where: { orgId, jobId, status: { not: 'void' } } });
  const quote = brief?.quotes[0];
  return {
    brief: { missingRequired: missing, openQuestions },
    quote: { accepted: !!quote?.acceptedAt, noCharge: !!brief?.noCharge || job.internal },
    slots: {
      required: assignments.length,
      filled: assignments.filter((a) => a.userId).length,
      accepted: assignments.filter((a) => a.status === 'accepted').length,
    },
    milestones,
    tasksUnverified,
    deliverables: { total: deliverableIds.length, withCurrentAsset: withAsset, publishedOrCancelled: publishedDeliverables },
    scriptApproved: scripts.length > 0 && scripts.every((s) => !!s.approvedVersionId),
    internalJob: job.internal,
    approvedAssetHash: job.approvedSha256,
    reportSent: !!job.reportSentAt,
    invoiceSettled: invoices.length > 0 && invoices.every((i) => i.status === 'paid' || i.status === 'written_off'),
  };
}

type SimpleEntity = 'task' | 'publication' | 'invoice' | 'proposal' | 'proof' | 'order' | 'socialPost';
const SIMPLE = {
  task: taskMachine,
  publication: publicationMachine,
  invoice: invoiceMachine,
  proposal: proposalMachine,
  proof: proofMachine,
  order: orderMachine,
  socialPost: postMachine,
} as unknown as Record<SimpleEntity, MachineDef<string, string, any>>;

/** Generic transition for entities with a single `status` column. */
export async function transitionEntity<C>(
  db: PrismaClient,
  entity: SimpleEntity,
  id: string,
  event: string,
  actor: TxActor,
  ctx: C,
  extra?: (tx: Prisma.TransactionClient, to: string) => Promise<Record<string, unknown> | void>,
) {
  return db.$transaction(async (tx) => {
    const delegate = (tx as unknown as Record<string, { findFirstOrThrow: Function; update: Function }>)[entity]!;
    const row = await delegate.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
    const r = pureTransition(SIMPLE[entity], row.status, event, actor, ctx);
    const data = { status: r.to, ...((extra && (await extra(tx, r.to))) || {}) };
    const after = await delegate.update({ where: { id }, data });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity, entityId: id, action: `transition:${event}`, before: { status: row.status }, after: data, ip: actor.ip });
    await emitEvent(tx, { orgId: actor.orgId, type: `${entity}.${event}`, entity, entityId: id, payload: { from: row.status, to: r.to, actorId: actor.id } });
    return after;
  });
}
