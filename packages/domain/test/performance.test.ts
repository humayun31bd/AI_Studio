import { describe, expect, it } from 'vitest';
import { dhakaMonthRange, performanceReport, type PerfTask } from '../src/performance';

const d = (s: string) => new Date(s);
const base: Omit<PerfTask, 'assigneeId'> = { dueAt: null, firstSubmittedAt: null, verifiedAt: null, reworkCount: 0, ratings: [], minutes: 0 };

describe('dhakaMonthRange', () => {
  it('uses Asia/Dhaka month boundaries', () => {
    const { start, end } = dhakaMonthRange('2026-12');
    expect(start.toISOString()).toBe('2026-11-30T18:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-31T18:00:00.000Z');
  });
  it('rejects bad input', () => {
    expect(() => dhakaMonthRange('2026-13')).toThrow();
    expect(() => dhakaMonthRange('dec')).toThrow();
  });
});

describe('performanceReport', () => {
  const { start, end } = dhakaMonthRange('2026-12');
  const tasks: PerfTask[] = [
    // on time, rated 5/4/3 by manager and 5/5/5 by client, 90 min
    { ...base, assigneeId: 'a', dueAt: d('2026-12-10T10:00Z'), firstSubmittedAt: d('2026-12-09T10:00Z'), verifiedAt: d('2026-12-11T10:00Z'), minutes: 90,
      ratings: [{ raterType: 'report_to', quality: 5, timeliness: 4, communication: 3 }, { raterType: 'client', quality: 5, timeliness: 5, communication: 5 }] },
    // late + reworked, 30 min
    { ...base, assigneeId: 'a', dueAt: d('2026-12-05T10:00Z'), firstSubmittedAt: d('2026-12-06T10:00Z'), verifiedAt: d('2026-12-07T10:00Z'), reworkCount: 1, minutes: 30 },
    // no due date
    { ...base, assigneeId: 'a', verifiedAt: d('2026-12-20T10:00Z') },
    // other user
    { ...base, assigneeId: 'b', dueAt: d('2026-12-10T10:00Z'), firstSubmittedAt: d('2026-12-10T10:00Z'), verifiedAt: d('2026-12-12T10:00Z') },
    // outside month (Dhaka Jan 1 00:30) and not verified
    { ...base, assigneeId: 'a', verifiedAt: d('2026-12-31T18:30Z') },
    { ...base, assigneeId: 'a' },
  ];
  const rows = performanceReport(tasks, start, end);

  it('counts only tasks verified in the month', () => {
    expect(rows.map((r) => [r.userId, r.done])).toEqual([['a', 3], ['b', 1]]);
  });
  it('computes on-time rate over dated tasks only', () => {
    expect(rows[0].onTime).toBe(1);
    expect(rows[0].onTimeRate).toBe(0.5);
    expect(rows[1].onTimeRate).toBe(1);
  });
  it('averages ratings, split by rater', () => {
    expect(rows[0].managerRating).toBe(4);
    expect(rows[0].clientRating).toBe(5);
    expect(rows[0].avgRating).toBe(4.5);
    expect(rows[1].avgRating).toBeNull();
  });
  it('rework rate and hours', () => {
    expect(rows[0].reworked).toBe(1);
    expect(rows[0].reworkRate).toBe(0.33);
    expect(rows[0].hours).toBe(2);
  });
});
