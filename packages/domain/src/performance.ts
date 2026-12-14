/** Monthly employee performance (spec 2a "Score"): tasks done, on-time %, average rating, rework rate. Pure. */

export interface PerfTask {
  assigneeId: string;
  dueAt: Date | null;
  /** First time the work was submitted for verification. */
  firstSubmittedAt: Date | null;
  verifiedAt: Date | null;
  reworkCount: number;
  /** Ratings on this task (each dimension 1-5). */
  ratings: { raterType: string; quality: number; timeliness: number; communication: number }[];
  minutes: number;
}

export interface PerfRow {
  userId: string;
  done: number;
  onTime: number;
  /** on-time share of done tasks that had a due date, 0-1, null when none had one */
  onTimeRate: number | null;
  /** mean of all rating dimensions (report_to + client), null when unrated */
  avgRating: number | null;
  managerRating: number | null;
  clientRating: number | null;
  reworked: number;
  reworkRate: number | null;
  hours: number;
}

const DHAKA_MS = 6 * 3600_000;

/** [start, end) of a YYYY-MM month in Asia/Dhaka, as UTC instants. */
export function dhakaMonthRange(month: string): { start: Date; end: Date } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new Error(`bad month ${month}`);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  return { start: new Date(Date.UTC(y, mo, 1) - DHAKA_MS), end: new Date(Date.UTC(y, mo + 1, 1) - DHAKA_MS) };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r2 = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);

/** Aggregate tasks verified inside [start, end) per assignee, sorted by tasks done. */
export function performanceReport(tasks: PerfTask[], start: Date, end: Date): PerfRow[] {
  const by = new Map<string, PerfTask[]>();
  for (const t of tasks) {
    if (!t.verifiedAt || t.verifiedAt < start || t.verifiedAt >= end) continue;
    by.set(t.assigneeId, [...(by.get(t.assigneeId) ?? []), t]);
  }
  const rows: PerfRow[] = [];
  for (const [userId, ts] of by) {
    const dated = ts.filter((t) => t.dueAt);
    const onTime = dated.filter((t) => t.firstSubmittedAt && t.firstSubmittedAt <= t.dueAt!).length;
    const score = (r: PerfTask['ratings'][number]) => (r.quality + r.timeliness + r.communication) / 3;
    const all = ts.flatMap((t) => t.ratings);
    const reworked = ts.filter((t) => t.reworkCount > 0).length;
    rows.push({
      userId,
      done: ts.length,
      onTime,
      onTimeRate: dated.length ? r2(onTime / dated.length) : null,
      avgRating: r2(mean(all.map(score))),
      managerRating: r2(mean(all.filter((r) => r.raterType === 'report_to').map(score))),
      clientRating: r2(mean(all.filter((r) => r.raterType === 'client').map(score))),
      reworked,
      reworkRate: r2(reworked / ts.length),
      hours: Math.round((ts.reduce((a, t) => a + t.minutes, 0) / 60) * 10) / 10,
    });
  }
  return rows.sort((a, b) => b.done - a.done || (b.avgRating ?? 0) - (a.avgRating ?? 0));
}
