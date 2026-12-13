import { prisma, transitionEntity, writeAudit, type TxActor } from '@ams/db';
import { computeUserRating, validateRating, transition, taskMachine, type Actor, type TaskEvent, type TaskGateCtx } from '@ams/domain';
import { z } from 'zod';
import { saveUpload, MAX_UPLOAD_BYTES, type StoredFile } from './storage';

type A = Actor & TxActor;

/**
 * Task loop 2a. Decision (docs/decisions.md D-task-assignee): a task's assignee is the
 * user holding an accepted slot on it (the actor if they hold one), Report To is
 * task.reportToId (set from the assignee's manager, falling back to whoever assigned).
 */
export async function taskCtx(orgId: string, taskId: string, actorId: string): Promise<TaskGateCtx & { taskReportTo: string | null }> {
  const task = await prisma.task.findFirstOrThrow({ where: { id: taskId, orgId }, include: { assignments: true, ratings: true } });
  const accepted = task.assignments.filter((a) => a.userId && a.status === 'accepted');
  const assigneeId = accepted.find((a) => a.userId === actorId)?.userId ?? accepted[0]?.userId ?? null;
  const reportTo = task.reportToId ? await prisma.user.findFirst({ where: { id: task.reportToId, orgId } }) : null;
  return {
    actorId,
    assigneeId,
    reportToId: task.reportToId,
    reportToManagerId: reportTo?.reportToId ?? null,
    hasRating: task.ratings.some((r) => r.raterType === 'report_to'),
    taskReportTo: task.reportToId,
  };
}

async function move(actor: A, taskId: string, event: TaskEvent, extra: Partial<TaskGateCtx> = {}, data?: Record<string, unknown>) {
  const ctx = { ...(await taskCtx(actor.orgId, taskId, actor.id)), ...extra };
  return transitionEntity(prisma, 'task', taskId, event, actor, ctx, async () => data);
}

/** Called when a user accepts a slot: if the task is still unassigned it becomes theirs. */
export async function claimTaskOnSlotAccept(actor: A, taskId: string) {
  const task = await prisma.task.findFirstOrThrow({ where: { id: taskId, orgId: actor.orgId } });
  if (task.status !== 'unassigned' && task.status !== 'client_requested') return;
  const me = await prisma.user.findFirstOrThrow({ where: { id: actor.id, orgId: actor.orgId } });
  const reportToId = task.reportToId ?? me.reportToId ?? task.assignedBy ?? null;
  await move(actor, taskId, 'assign', { assigneeId: actor.id }, { reportToId });
  await move(actor, taskId, 'accept', { assigneeId: actor.id });
}

export async function startTask(actor: A, taskId: string) {
  return move(actor, taskId, 'start');
}

const SubmitInput = z.object({
  report: z.string().trim().min(3).max(8000),
  hours: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  links: z.array(z.string().url()).max(20).default([]),
});

export async function submitTask(actor: A, taskId: string, raw: unknown, files: File[] = []) {
  const input = SubmitInput.parse(raw);
  const real = files.filter((f) => f && f.size > 0);
  if (real.length > 10) throw new Error('max 10 files');
  if (real.some((f) => f.size > MAX_UPLOAD_BYTES)) throw new Error('file too large');
  const ctx = await taskCtx(actor.orgId, taskId, actor.id);
  if (ctx.assigneeId !== actor.id) throw new Error('only the assignee can submit');
  const n = (await prisma.taskSubmission.count({ where: { taskId, orgId: actor.orgId } })) + 1;
  // Transition first (gates), then record the submission with its audit row.
  await move(actor, taskId, 'submit', { submissionHasReport: true });
  const stored: StoredFile[] = [];
  for (const f of real) stored.push(await saveUpload(actor.orgId, f));
  const refs = [...input.links, ...stored];
  await prisma.$transaction(async (tx) => {
    const s = await tx.taskSubmission.create({
      data: { orgId: actor.orgId, taskId, n, submittedBy: actor.id, reportText: input.report, hours: input.hours ?? null, outputRefs: refs as object[] },
    });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'task_submission', entityId: s.id, action: 'create', after: { n, hours: input.hours, links: input.links, files: stored.map((f) => ({ name: f.name, sha256: f.sha256 })) }, ip: actor.ip });
  });
}

const VerifyInput = z.object({
  decision: z.enum(['verify', 'rework', 'reject']),
  comment: z.string().trim().max(4000).optional(),
  quality: z.coerce.number().int().optional(),
  timeliness: z.coerce.number().int().optional(),
  communication: z.coerce.number().int().optional(),
});

/** Report To (or their manager) decides on the latest submission. Verify requires a rating. */
export async function verifyTask(actor: A, taskId: string, raw: unknown) {
  const input = VerifyInput.parse(raw);
  const sub = await prisma.taskSubmission.findFirst({ where: { taskId, orgId: actor.orgId }, orderBy: { n: 'desc' } });
  if (!sub) throw new Error('no submission to verify');
  const ctx = await taskCtx(actor.orgId, taskId, actor.id);
  let rating: { quality: number; timeliness: number; communication: number } | null = null;
  if (input.decision === 'verify') {
    rating = { quality: input.quality ?? 0, timeliness: input.timeliness ?? 0, communication: input.communication ?? 0 };
    validateRating(rating);
  }
  const extra: Partial<TaskGateCtx> = { hasRating: ctx.hasRating || !!rating, reworkComment: input.comment };
  const data: Record<string, unknown> =
    input.decision === 'verify'
      ? { verifiedBy: actor.id, verifiedAt: new Date() }
      : input.decision === 'rework'
        ? { reworkCount: { increment: 1 } }
        : {};
  await prisma.$transaction(async (tx) => {
    // Pre-check the gate in a pure way before writing rating rows.
    const task = await tx.task.findFirstOrThrow({ where: { id: taskId, orgId: actor.orgId } });
    transition(taskMachine, task.status as never, input.decision, actor, { ...ctx, ...extra });
    const v = await tx.taskVerification.create({ data: { orgId: actor.orgId, submissionId: sub.id, verifierId: actor.id, decision: input.decision, comments: input.comment ?? null } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'task_verification', entityId: v.id, action: input.decision, after: { comment: input.comment }, ip: actor.ip });
    if (rating) {
      const r = await tx.taskRating.upsert({
        where: { taskId_raterType: { taskId, raterType: 'report_to' } },
        create: { orgId: actor.orgId, taskId, raterId: actor.id, raterType: 'report_to', ...rating, comment: input.comment ?? null },
        update: { raterId: actor.id, ...rating, comment: input.comment ?? null },
      });
      await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'task_rating', entityId: r.id, action: 'rate', after: rating, ip: actor.ip });
    }
  });
  await move(actor, taskId, input.decision, extra, data);
  if (rating && ctx.assigneeId) await refreshUserRating(actor.orgId, ctx.assigneeId);
}

export async function closeTask(actor: A, taskId: string) {
  return move(actor, taskId, 'close');
}

/** Recompute the rolling 90-day rating over every task the user held an accepted slot on. */
export async function refreshUserRating(orgId: string, userId: string) {
  const slots = await prisma.taskAssignment.findMany({ where: { orgId, userId, status: 'accepted' }, select: { taskId: true } });
  const ratings = await prisma.taskRating.findMany({ where: { orgId, taskId: { in: slots.map((s) => s.taskId) } } });
  const score = computeUserRating(
    ratings.map((r) => ({ raterType: r.raterType as 'report_to' | 'client', quality: r.quality, timeliness: r.timeliness, communication: r.communication, createdAt: r.createdAt })),
    new Date(),
  );
  await prisma.user.update({ where: { id: userId }, data: { rating: score === null ? null : score.toFixed(2) } });
}
