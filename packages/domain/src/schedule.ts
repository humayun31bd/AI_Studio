/** Back-schedule milestones from the deadline (spec Stage 2). Offsets are in days before deadline. */
export const DEFAULT_MILESTONE_OFFSETS = {
  script_due: 7,
  first_cut_due: 4,
  review_due: 2,
  publish: 0,
} as const;

export type MilestoneKind = keyof typeof DEFAULT_MILESTONE_OFFSETS;

export function backSchedule(
  deadline: Date,
  now: Date,
  offsets: Record<MilestoneKind, number> = DEFAULT_MILESTONE_OFFSETS,
): { kind: MilestoneKind; dueAt: Date; compressed: boolean }[] {
  const totalSpan = Math.max(...Object.values(offsets));
  const available = (deadline.getTime() - now.getTime()) / 86_400_000;
  const ratio = available < totalSpan && totalSpan > 0 ? Math.max(0, available) / totalSpan : 1;
  return (Object.keys(offsets) as MilestoneKind[]).map((kind) => ({
    kind,
    dueAt: new Date(deadline.getTime() - offsets[kind] * ratio * 86_400_000),
    compressed: ratio < 1,
  }));
}

/** Working-hours between two dates (Sun-Thu, 9:00-18:00, BD week). Used for 24h / 48h verification escalation. */
export function workingHoursBetween(from: Date, to: Date): number {
  if (to <= from) return 0;
  let hours = 0;
  const cur = new Date(from);
  cur.setMinutes(0, 0, 0);
  while (cur < to) {
    const day = cur.getDay(); // 5 = Fri, 6 = Sat weekend in BD
    const h = cur.getHours();
    if (day !== 5 && day !== 6 && h >= 9 && h < 18 && cur >= from) hours++;
    cur.setHours(cur.getHours() + 1);
  }
  return hours;
}

export function verificationEscalation(submittedAt: Date, now: Date): 'none' | 'remind' | 'escalate' {
  const h = workingHoursBetween(submittedAt, now);
  if (h >= 48) return 'escalate';
  if (h >= 24) return 'remind';
  return 'none';
}
