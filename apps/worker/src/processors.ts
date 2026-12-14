interface Job<T = any> {
  id: string;
  name: string;
  data: T;
}
import { prisma, transitionEntity, writeAudit } from '@ams/db';
import { runAgent, type AgentKey } from '@ams/ai';
import { computeUserRating, verificationEscalation } from '@ams/domain';
import { log } from './log';
import { dispatchDuePosts, scheduleMetrics } from './social';
import { saveAiScriptVersion } from './production';
import { applyReportSummary, forwardToTelegram, monthlyReports, pollYouTube } from './inbox';

const SYSTEM = (orgId: string) => ({ id: 'system', orgId, roles: ['system' as const] });

/* ----------------------------------------------------------------- AI */

export interface AiJobData {
  runId: string;
  orgId: string;
  agent: AgentKey;
  input: Record<string, unknown>;
  entity?: string;
  entityId?: string;
}

/** Runs an agent and stores the DRAFT next to the entity. Never applies it (rule 4). */
export async function aiProcessor(job: Job<AiJobData>) {
  const d = job.data;
  const { output } = await runAgent(d.agent, d.input, { db: prisma, orgId: d.orgId, runId: d.runId, entity: d.entity, entityId: d.entityId });
  if (d.agent === 'brief_clarifier' && d.entityId) {
    const o = output as { questions: { id: string; text: unknown }[] };
    await prisma.brief.update({
      where: { id: d.entityId },
      data: { aiQuestions: { ...(output as object), questions: o.questions.map((q) => ({ ...q, answered: false, waived: false })), runId: d.runId } as object },
    });
  }
  if ((d.agent === 'script_writer' || d.agent === 'localiser') && d.entity === 'script' && d.entityId) {
    const lang = String(d.input.language ?? d.input.target ?? 'bn');
    const v = await saveAiScriptVersion(d.orgId, d.entityId, d.runId, output as never, lang);
    return { runId: d.runId, scriptVersionId: v.id };
  }
  if (d.agent === 'reply_drafter' && d.entity === 'inbox_thread' && d.entityId) {
    const o = output as { reply: string; needs_human: boolean; reason?: string };
    await prisma.inboxThread.update({ where: { id: d.entityId }, data: { aiDraft: o.needs_human ? `⚠ ${o.reason ?? 'needs a person'}\n${o.reply}` : o.reply } });
  }
  if (d.agent === 'performance_summariser' && d.entity === 'client_report' && d.entityId) await applyReportSummary(d.entityId, output as never);
  return { runId: d.runId };
}

/* -------------------------------------------------------------- EVENTS */

export interface DomainEvent {
  id: string;
  orgId: string;
  type: string;
  entity: string;
  entityId: string;
  payload: Record<string, unknown>;
}

/** Reacts to domain events: notifications and follow-up jobs. */
export async function eventProcessor(job: Job<DomainEvent>) {
  const e = job.data;
  log.info({ type: e.type, entity: e.entity, id: e.entityId }, 'event');
  if (e.entity === 'task') {
    const task = await prisma.task.findUnique({ where: { id: e.entityId }, include: { assignments: true } });
    if (!task) return;
    const notify = async (userId: string | null | undefined, bn: string, en: string) => {
      if (!userId) return;
      await prisma.notification.create({ data: { orgId: e.orgId, userId, kind: e.type, titleBn: bn, titleEn: en, link: `/studio/jobs/${task.jobId}#task-${task.id}` } });
    };
    const assignee = task.assignments.find((a) => a.userId && a.status === 'accepted')?.userId ?? task.assignments.find((a) => a.userId)?.userId;
    if (e.type === 'task.reject') await notify(assignee, `বাতিল: ${task.title}`, `Rejected: ${task.title}`);
    if (e.type === 'task.submit') await notify(task.reportToId, `যাচাই করুন: ${task.title}`, `To verify: ${task.title}`);
    if (e.type === 'task.rework') await notify(assignee, `পুনরায় কাজ: ${task.title}`, `Rework requested: ${task.title}`);
    if (e.type === 'task.verify') await notify(assignee, `যাচাই সম্পন্ন: ${task.title}`, `Verified: ${task.title}`);
  }
}

/* ---------------------------------------------------------------- CRON */

/** 24h auto-accept of task assignments (spec Stage 2 gate). */
export async function autoAcceptAssignments(now = new Date()) {
  const cutoff = new Date(now.getTime() - 24 * 3600_000);
  const stale = await prisma.taskAssignment.findMany({ where: { status: 'assigned', assignedAt: { lte: cutoff } }, include: { task: true } });
  for (const a of stale) {
    await prisma.$transaction(async (tx) => {
      await tx.taskAssignment.update({ where: { id: a.id }, data: { status: 'accepted' } });
      await writeAudit(tx, { orgId: a.orgId, actorId: null, entity: 'task_assignment', entityId: a.id, action: 'auto_accept_24h', before: { status: 'assigned' }, after: { status: 'accepted' } });
    });
    if (a.task.status === 'assigned') {
      await transitionEntity(prisma, 'task', a.taskId, 'accept', SYSTEM(a.orgId), { actorId: 'system' }).catch((err) => log.warn({ err }, 'auto-accept transition'));
    }
  }
  return stale.length;
}

/** 24 working hours -> remind Report To; 48 -> escalate to their manager (spec 2a). */
export async function verificationReminders(now = new Date()) {
  const tasks = await prisma.task.findMany({ where: { status: 'submitted' }, include: { submissions: { orderBy: { n: 'desc' }, take: 1 } } });
  let sent = 0;
  for (const t of tasks) {
    const sub = t.submissions[0];
    if (!sub || !t.reportToId) continue;
    const level = verificationEscalation(sub.submittedAt, now);
    if (level === 'none') continue;
    const kind = `task.verify_${level}`;
    const already = await prisma.notification.findFirst({ where: { kind, link: `/studio/jobs/${t.jobId}#task-${t.id}`, createdAt: { gte: sub.submittedAt } } });
    if (already) continue;
    let userId = t.reportToId;
    if (level === 'escalate') {
      const rt = await prisma.user.findUnique({ where: { id: t.reportToId } });
      userId = rt?.reportToId ?? t.reportToId;
    }
    await prisma.notification.create({
      data: { orgId: t.orgId, userId, kind, titleBn: `যাচাই বাকি: ${t.title}`, titleEn: `Verification overdue: ${t.title}`, link: `/studio/jobs/${t.jobId}#task-${t.id}` },
    });
    sent++;
  }
  return sent;
}

/** Nightly: users.rating = 90-day weighted (report_to 70%, client 30%). */
export async function recomputeRatings(now = new Date()) {
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const users = await prisma.user.findMany({ where: { deletedAt: null } });
  for (const u of users) {
    const ratings = await prisma.taskRating.findMany({
      where: { createdAt: { gte: since }, task: { assignments: { some: { userId: u.id } } } },
    });
    const r = computeUserRating(
      ratings.map((x) => ({ raterType: x.raterType as 'report_to' | 'client', quality: x.quality, timeliness: x.timeliness, communication: x.communication, createdAt: x.createdAt })),
      now,
    );
    await prisma.user.update({ where: { id: u.id }, data: { rating: r === null ? null : r.toFixed(2) } });
  }
}

export async function cronProcessor(job: Job) {
  switch (job.name) {
    case 'auto-accept':
      return { accepted: await autoAcceptAssignments() };
    case 'verify-reminders':
      return { sent: await verificationReminders() };
    case 'recompute-ratings':
      return recomputeRatings();
    case 'social-due':
      return dispatchDuePosts();
    case 'social-metrics':
      return scheduleMetrics();
    case 'inbox-youtube':
      return pollYouTube();
    case 'monthly-reports':
      return monthlyReports();
    case 'telegram-forward':
      return forwardToTelegram();
    default:
      log.warn({ name: job.name }, 'unknown cron job');
  }
}
