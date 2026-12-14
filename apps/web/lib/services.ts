import { prisma, transitionJob, writeAudit, nextCode, type TxActor } from '@ams/db';
import {
  assertCan,
  quoteFromRateCard,
  toMinor,
  fromMinor,
  backSchedule,
  rankCandidates,
  type Actor,
  type JobEvent,
} from '@ams/domain';
import { z } from 'zod';
import { enqueue } from './queue';
import { claimTaskOnSlotAccept } from './tasks';
import { notify } from './notify';
import { saveUpload, MAX_UPLOAD_BYTES, type StoredFile } from './storage';

type A = Actor & TxActor;

export const BriefInput = z.object({
  clientId: z.string().uuid(),
  brandId: z.string().uuid().optional().nullable(),
  title: z.string().min(2).max(200),
  jobType: z.enum(['video', 'reel', 'social', 'article', 'podcast', 'ad']),
  objective: z.enum(['awareness', 'sales', 'leads', 'education']).optional(),
  audience: z.string().max(2000).optional(),
  languages: z.array(z.enum(['bn', 'en'])).min(1),
  channels: z.array(z.string()).default([]),
  keyMessage: z.string().max(4000).optional(),
  tone: z.string().max(200).optional(),
  budget: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  deadline: z.coerce.date().optional(),
  deliverables: z
    .array(z.object({ kind: z.string(), format: z.string().optional(), qty: z.coerce.number().int().min(1).max(500), durationS: z.coerce.number().int().optional() }))
    .default([]),
});

/** Stage 1: create brief + its job (stage=brief, status=draft). */
export async function createBrief(actor: A, raw: unknown) {
  const input = BriefInput.parse(raw);
  assertCan(actor, 'brief.edit', { orgId: actor.orgId, clientId: input.clientId });
  return prisma.$transaction(async (tx) => {
    const client = await tx.client.findFirstOrThrow({ where: { id: input.clientId, orgId: actor.orgId } });
    const brief = await tx.brief.create({
      data: {
        orgId: actor.orgId,
        clientId: client.id,
        brandId: input.brandId ?? null,
        title: input.title,
        jobType: input.jobType,
        objective: input.objective,
        audience: input.audience,
        languages: input.languages,
        channels: input.channels,
        keyMessage: input.keyMessage,
        tone: input.tone,
        budget: input.budget,
        deadline: input.deadline,
        createdBy: actor.id,
        deliverables: { create: input.deliverables.map((d) => ({ orgId: actor.orgId, kind: d.kind, format: d.format, qty: d.qty, durationS: d.durationS })) },
      },
    });
    const code = await nextCode(tx, actor.orgId, 'MS');
    const job = await tx.job.create({
      data: { orgId: actor.orgId, briefId: brief.id, clientId: client.id, code, title: input.title, stage: 'brief', status: 'draft', dueAt: input.deadline, createdBy: actor.id },
    });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'brief', entityId: brief.id, action: 'create', after: { ...input, jobId: job.id, code } as object, ip: actor.ip });
    return { brief, job };
  });
}

export async function jobTransition(actor: A, jobId: string, event: JobEvent) {
  return transitionJob(prisma, jobId, event, actor);
}

/** Queue the Brief Clarifier. Returns ai_run id (202 semantics). */
export async function requestClarify(actor: A, briefId: string) {
  const brief = await prisma.brief.findFirstOrThrow({ where: { id: briefId, orgId: actor.orgId }, include: { deliverables: true } });
  assertCan(actor, 'brief.edit', { orgId: actor.orgId, clientId: brief.clientId });
  const kit = brief.brandId ? await prisma.brandKit.findFirst({ where: { brandId: brief.brandId, orgId: actor.orgId } }) : null;
  const input = {
    languages: brief.languages.join(','),
    brief: { title: brief.title, jobType: brief.jobType, objective: brief.objective, audience: brief.audience, channels: brief.channels, keyMessage: brief.keyMessage, budget: brief.budget?.toString(), deadline: brief.deadline, deliverables: brief.deliverables },
    brandKit: kit ? { tone: kit.tone, forbiddenWords: kit.forbiddenWords, colours: kit.colours } : {},
  };
  const run = await prisma.aiRun.create({
    data: { orgId: actor.orgId, agent: 'brief_clarifier', promptKey: 'brief_clarifier', promptVersion: 1, model: 'pending', entity: 'brief', entityId: brief.id, status: 'queued', input: input as object },
  });
  await enqueue('ai', 'brief_clarifier', { runId: run.id, orgId: actor.orgId, agent: 'brief_clarifier', input, entity: 'brief', entityId: brief.id });
  const job = await prisma.job.findFirst({ where: { briefId, orgId: actor.orgId } });
  if (job && job.stage === 'brief' && job.status === 'submitted') await transitionJob(prisma, job.id, 'clarify', actor).catch(() => null);
  return run.id;
}

/** Human accepts / answers / waives AI suggestions one by one. */
export async function resolveQuestion(actor: A, briefId: string, qid: string, action: 'answer' | 'waive', answer?: string) {
  return prisma.$transaction(async (tx) => {
    const brief = await tx.brief.findFirstOrThrow({ where: { id: briefId, orgId: actor.orgId } });
    assertCan(actor, 'brief.edit', { orgId: actor.orgId, clientId: brief.clientId });
    const ai = (brief.aiQuestions ?? {}) as { questions?: { id: string; answered?: boolean; waived?: boolean; answer?: string }[] };
    const questions = (ai.questions ?? []).map((q) => (q.id === qid ? { ...q, answered: action === 'answer', waived: action === 'waive', answer } : q));
    await tx.brief.update({ where: { id: brief.id }, data: { aiQuestions: { ...ai, questions } as object } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'brief', entityId: brief.id, action: `question.${action}`, after: { qid, answer }, ip: actor.ip });
  });
}

export async function acceptSuggestedDeliverable(actor: A, briefId: string, d: { kind: string; format?: string; qty: number; duration_s?: number }) {
  return prisma.$transaction(async (tx) => {
    const brief = await tx.brief.findFirstOrThrow({ where: { id: briefId, orgId: actor.orgId } });
    assertCan(actor, 'brief.edit', { orgId: actor.orgId, clientId: brief.clientId });
    const row = await tx.briefDeliverable.create({ data: { orgId: actor.orgId, briefId, kind: d.kind, format: d.format, qty: d.qty, durationS: d.duration_s ? Math.round(d.duration_s) : null } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'brief_deliverable', entityId: row.id, action: 'accept_ai_suggestion', after: d, ip: actor.ip });
  });
}

/** Rate card x deliverables -> quote (money in Decimal strings, never floats). Moves job to brief.quoted. */
export async function buildQuote(actor: A, briefId: string) {
  const brief = await prisma.brief.findFirstOrThrow({ where: { id: briefId, orgId: actor.orgId }, include: { deliverables: true, quotes: true } });
  const card = await prisma.rateCard.findMany({ where: { orgId: actor.orgId } });
  const calc = quoteFromRateCard(
    brief.deliverables.map((d) => ({ kind: d.kind, format: d.format ?? undefined, qty: d.qty })),
    card.map((c) => ({ kind: c.kind, format: c.format ?? undefined, unitPrice: toMinor(c.unitPrice.toFixed(2)), vatPct: c.vatPct.toString() })),
  );
  const job = await prisma.job.findFirstOrThrow({ where: { briefId, orgId: actor.orgId } });
  // Gate first (required fields, open questions), then persist the quote.
  await transitionJob(prisma, job.id, 'quote.sent', actor);
  const quote = await prisma.$transaction(async (tx) => {
    const q = await tx.quote.create({
      data: {
        orgId: actor.orgId,
        briefId,
        version: brief.quotes.length + 1,
        subtotal: fromMinor(calc.subtotal),
        vat: fromMinor(calc.vat),
        total: fromMinor(calc.total),
        validUntil: new Date(Date.now() + 14 * 86_400_000),
        lines: {
          create: calc.lines.map((l) => ({ orgId: actor.orgId, description: l.description, qty: l.qty, unitPrice: fromMinor(l.unitPrice), vatPct: l.vatPct, net: fromMinor(l.net), vat: fromMinor(l.vat), total: fromMinor(l.total) })),
        },
      },
    });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'quote', entityId: q.id, action: 'create', after: { total: q.total.toString() }, ip: actor.ip });
    return q;
  });
  return quote;
}

const SLOTS_BY_KIND: Record<string, string[]> = {
  reel: ['writer', 'editor', 'voice', 'reviewer', 'approver'],
  video: ['writer', 'editor', 'voice', 'reviewer', 'approver'],
  trailer: ['writer', 'editor', 'reviewer', 'approver'],
  post: ['writer', 'designer', 'reviewer', 'approver'],
  article: ['writer', 'reviewer', 'approver'],
  podcast: ['writer', 'voice', 'editor', 'reviewer', 'approver'],
  ad: ['writer', 'designer', 'reviewer', 'approver'],
};

/** Client e-accepts quote (name + checkbox + timestamp + IP). Fires quote.accepted, then opens tasks + milestones. */
export async function acceptQuote(actor: A, quoteId: string, signerName: string) {
  const quote = await prisma.quote.findFirstOrThrow({ where: { id: quoteId, orgId: actor.orgId }, include: { brief: { include: { deliverables: true } } } });
  assertCan(actor, 'quote.accept', { orgId: actor.orgId, clientId: quote.brief.clientId });
  if (quote.acceptedAt) throw new Error('Quote already accepted');
  await prisma.$transaction(async (tx) => {
    await tx.quote.update({ where: { id: quote.id }, data: { acceptedAt: new Date(), acceptedBy: signerName, acceptedIp: actor.ip ?? null } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'quote', entityId: quote.id, action: 'e_accept', after: { signerName, ip: actor.ip }, ip: actor.ip });
  });
  const job = await prisma.job.findFirstOrThrow({ where: { briefId: quote.briefId, orgId: actor.orgId } });
  await transitionJob(prisma, job.id, 'quote.accepted', actor);
  await openAssignment(actor.orgId, job.id);
  return job;
}

/** Stage 2 kickoff: one task per deliverable with role slots, milestones back-scheduled. */
export async function openAssignment(orgId: string, jobId: string) {
  const job = await prisma.job.findFirstOrThrow({ where: { id: jobId, orgId } });
  const brief = await prisma.brief.findFirstOrThrow({ where: { id: job.briefId!, orgId }, include: { deliverables: true, quotes: { orderBy: { version: 'desc' }, take: 1 } } });
  await prisma.$transaction(async (tx) => {
    if ((await tx.task.count({ where: { jobId, orgId } })) > 0) return;
    for (const d of brief.deliverables) {
      const task = await tx.task.create({
        data: { orgId, jobId, deliverableId: d.id, title: `${d.qty} x ${d.kind}${d.format ? ' ' + d.format : ''}`, stage: 'production', status: 'unassigned', dueAt: brief.deadline, clientVisible: true },
      });
      for (const slot of SLOTS_BY_KIND[d.kind] ?? ['writer', 'reviewer', 'approver']) {
        await tx.taskAssignment.create({ data: { orgId, taskId: task.id, slot } });
      }
    }
    if (brief.deadline) {
      for (const m of backSchedule(brief.deadline, new Date())) await tx.milestone.create({ data: { orgId, jobId, kind: m.kind, dueAt: m.dueAt } });
    }
    await tx.job.update({ where: { id: jobId }, data: { includedRevisions: brief.quotes[0]?.includedRevisions ?? 2 } });
  });
}

/** Deterministic top-5 per slot (AI reason is optional and added by the worker). */
export async function recommendFor(orgId: string, assignmentId: string) {
  const a = await prisma.taskAssignment.findFirstOrThrow({ where: { id: assignmentId, orgId }, include: { task: true } });
  const brief = a.task.jobId ? await prisma.brief.findFirst({ where: { orgId, id: (await prisma.job.findFirst({ where: { id: a.task.jobId, orgId } }))?.briefId ?? '' } }) : null;
  const users = await prisma.user.findMany({ where: { orgId, deletedAt: null, clientId: null, authorId: null } });
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  const open = await prisma.task.findMany({ where: { orgId, status: { in: ['assigned', 'accepted', 'in_progress', 'rework'] } }, include: { assignments: true } });
  const load = new Map<string, number>();
  for (const t of open) for (const as of t.assignments) if (as.userId) load.set(as.userId, (load.get(as.userId) ?? 0) + Number(t.estHours ?? 4));
  const skillFor: Record<string, string[]> = { writer: ['script', 'copy'], editor: ['video'], designer: ['design'], voice: ['voice'], reviewer: [], approver: [] };
  return rankCandidates(
    users.map((u) => ({
      userId: u.id,
      skillTags: u.skillTags,
      languages: u.languages,
      openHoursThisWeek: load.get(u.id) ?? 0,
      weeklyCapacity: u.weeklyHours,
      rating: u.rating ? Number(u.rating) : null,
      availableBeforeDue: (load.get(u.id) ?? 0) < u.weeklyHours,
    })),
    { skills: skillFor[a.slot] ?? [], languages: brief?.languages ?? ['bn'] },
  ).map((r) => ({ ...r, name: users.find((u) => u.id === r.userId)?.name ?? '' }));
}

/** Producer picks a person for a slot (AI never auto-assigns). */
export async function assignSlot(actor: A, assignmentId: string, userId: string) {
  assertCan(actor, 'team.assign', { orgId: actor.orgId });
  return prisma.$transaction(async (tx) => {
    const a = await tx.taskAssignment.findFirstOrThrow({ where: { id: assignmentId, orgId: actor.orgId } });
    await tx.user.findFirstOrThrow({ where: { id: userId, orgId: actor.orgId } });
    const after = await tx.taskAssignment.update({ where: { id: a.id }, data: { userId, status: 'assigned', assignedAt: new Date() } });
    await tx.task.updateMany({ where: { id: a.taskId, orgId: actor.orgId, assignedBy: null }, data: { assignedBy: actor.id } });
    const task = await tx.task.findUniqueOrThrow({ where: { id: a.taskId } });
    await notify(tx, { orgId: actor.orgId, userId, kind: 'task.slot_assigned', bn: `নতুন কাজ (${a.slot}): ${task.title}`, en: `New task (${a.slot}): ${task.title}`, link: `/studio/jobs/${task.jobId}#task-${task.id}` });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'task_assignment', entityId: a.id, action: 'assign', before: { userId: a.userId }, after: { userId }, ip: actor.ip });
    return after;
  });
}

export async function respondAssignment(actor: A, assignmentId: string, accept: boolean, reason?: string) {
  const taskId = await prisma.$transaction(async (tx) => {
    const a = await tx.taskAssignment.findFirstOrThrow({ where: { id: assignmentId, orgId: actor.orgId, userId: actor.id } });
    const data = accept ? { status: 'accepted' } : { status: 'open', userId: null, declineReason: reason ?? '' };
    await tx.taskAssignment.update({ where: { id: a.id }, data });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'task_assignment', entityId: a.id, action: accept ? 'accept' : 'decline', before: { status: a.status }, after: data, ip: actor.ip });
    return a.taskId;
  });
  if (accept) await claimTaskOnSlotAccept(actor, taskId);
}

/* ---------------- brief attachments ---------------- */
export type BriefFile = StoredFile & { uploadedBy?: string; at?: string };
export const briefFiles = (refs: unknown): BriefFile[] =>
  (Array.isArray(refs) ? refs : []).filter((r): r is BriefFile => !!r && typeof r === 'object' && (r as { kind?: string }).kind === 'file');

/** Attach files (max 10 per upload, 30 per brief). Stored on host disk; kept in briefs.references. */
export async function addBriefAttachments(actor: A, briefId: string, files: File[]) {
  const real = files.filter((f) => f && f.size > 0);
  if (!real.length) throw new Error('no file selected');
  if (real.length > 10) throw new Error('max 10 files');
  if (real.some((f) => f.size > MAX_UPLOAD_BYTES)) throw new Error('file too large');
  const brief = await prisma.brief.findFirstOrThrow({ where: { id: briefId, orgId: actor.orgId } });
  assertCan(actor, 'brief.edit', { orgId: actor.orgId, clientId: brief.clientId });
  const refs = Array.isArray(brief.references) ? (brief.references as object[]) : [];
  if (briefFiles(refs).length + real.length > 30) throw new Error('max 30 attachments per brief');
  const added: BriefFile[] = [];
  for (const f of real) added.push({ ...(await saveUpload(actor.orgId, f)), uploadedBy: actor.id, at: new Date().toISOString() });
  await prisma.$transaction(async (tx) => {
    await tx.brief.update({ where: { id: brief.id }, data: { references: [...refs, ...added] as object[] } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'brief', entityId: brief.id, action: 'attach', after: { files: added.map((f) => ({ name: f.name, sha256: f.sha256 })) }, ip: actor.ip });
  });
  return added;
}

/** Remove an attachment from the brief (file stays on disk for audit). */
export async function removeBriefAttachment(actor: A, briefId: string, key: string) {
  const brief = await prisma.brief.findFirstOrThrow({ where: { id: briefId, orgId: actor.orgId } });
  assertCan(actor, 'brief.edit', { orgId: actor.orgId, clientId: brief.clientId });
  const refs = Array.isArray(brief.references) ? (brief.references as { key?: string; name?: string }[]) : [];
  const gone = refs.find((r) => r && r.key === key);
  if (!gone) throw new Error('attachment not found');
  await prisma.$transaction(async (tx) => {
    await tx.brief.update({ where: { id: brief.id }, data: { references: refs.filter((r) => r !== gone) as object[] } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'brief', entityId: brief.id, action: 'detach', after: { name: gone.name ?? '', key }, ip: actor.ip });
  });
}
