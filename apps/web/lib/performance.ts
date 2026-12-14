import { prisma } from '@ams/db';
import { dhakaMonthRange, performanceReport, type PerfRow, type PerfTask } from '@ams/domain';

/** Who sees everyone's numbers; everyone else sees only their own row. */
export const canSeeAllPerformance = (roles: readonly string[]) => roles.some((r) => r === 'admin' || r === 'producer' || r === 'account_manager');

export const currentMonth = (now = new Date()) => new Date(now.getTime() + 6 * 3600_000).toISOString().slice(0, 7);

/**
 * Monthly employee performance: tasks verified in the month, credited to whoever submitted the work.
 * On time = first submission at or before the due date. Ratings = report_to + client ratings on those tasks.
 */
export async function loadPerformance(orgId: string, month: string, onlyUserId?: string): Promise<(PerfRow & { name: string; designation: string | null })[]> {
  const { start, end } = dhakaMonthRange(month);
  const tasks = await prisma.task.findMany({
    where: { orgId, verifiedAt: { gte: start, lt: end }, ...(onlyUserId ? { submissions: { some: { submittedBy: onlyUserId } } } : {}) },
    select: {
      dueAt: true,
      verifiedAt: true,
      reworkCount: true,
      submissions: { select: { submittedBy: true, submittedAt: true, n: true }, orderBy: { n: 'asc' } },
      ratings: { select: { raterType: true, quality: true, timeliness: true, communication: true } },
      timeLogs: { select: { userId: true, minutes: true } },
    },
  });
  const perf: PerfTask[] = [];
  for (const t of tasks) {
    const first = t.submissions[0];
    if (!first) continue;
    const assigneeId = t.submissions[t.submissions.length - 1]!.submittedBy;
    if (onlyUserId && assigneeId !== onlyUserId) continue;
    perf.push({
      assigneeId,
      dueAt: t.dueAt,
      firstSubmittedAt: first.submittedAt,
      verifiedAt: t.verifiedAt,
      reworkCount: t.reworkCount,
      ratings: t.ratings,
      minutes: t.timeLogs.filter((l) => l.userId === assigneeId).reduce((a, l) => a + l.minutes, 0),
    });
  }
  const rows = performanceReport(perf, start, end);
  const users = await prisma.user.findMany({ where: { orgId, id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true, designation: true } });
  return rows.map((r) => {
    const u = users.find((x) => x.id === r.userId);
    return { ...r, name: u?.name ?? r.userId.slice(0, 8), designation: u?.designation ?? null };
  });
}
