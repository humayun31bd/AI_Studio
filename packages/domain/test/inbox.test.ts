import { describe, expect, it } from 'vitest';
import { buildReport, checkReply, monthRange, nextStatus, previousMonth, replyWindow, slaState, triage } from '../src/inbox';

const now = new Date('2026-12-13T12:00:00Z');
const h = (n: number) => new Date(now.getTime() - n * 3600_000);

describe('inbox rules', () => {
  it('24h window for DMs only', () => {
    expect(replyWindow('facebook', 'comment', null, now).open).toBe(true);
    expect(replyWindow('whatsapp', 'dm', h(23), now).open).toBe(true);
    expect(replyWindow('whatsapp', 'dm', h(25), now).open).toBe(false);
    expect(replyWindow('instagram', 'dm', null, now).open).toBe(false);
    expect(checkReply('whatsapp', 'dm', 'hi', h(30), now)[0]).toMatch(/24-hour/);
    expect(checkReply('instagram', 'comment', 'x'.repeat(1001), null, now)[0]).toMatch(/1000/);
    expect(checkReply('facebook', 'comment', '  ', null, now)).toContain('reply is empty');
  });
  it('SLA', () => {
    expect(slaState(h(3), null, 'normal', now).breached).toBe(true);
    expect(slaState(h(1), h(0.5), 'normal', now).breached).toBe(false);
    expect(slaState(h(0.25), null, 'high', now).minutesLeft).toBe(15);
  });
  it('status transitions', () => {
    expect(nextStatus('closed', 'inbound')).toBe('open');
    expect(nextStatus('open', 'reply')).toBe('pending');
    expect(nextStatus('closed', 'reply')).toBe('closed');
  });
  it('triage Bangla + English', () => {
    expect(triage('আমি টাকা ফেরত চাই, প্রতারণা!').priority).toBe('high');
    expect(triage('দাম কত?').tags).toContain('question');
    expect(triage('www.spam.biz').priority).toBe('low');
  });
  it('months', () => {
    expect(previousMonth(new Date('2026-01-05T00:00:00Z'))).toBe('2025-12');
    expect(monthRange('2026-02').to.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(() => monthRange('2026-13')).toThrow();
  });
  it('report numbers', () => {
    const p = (id: string, network: string, views: number, likes: number) => ({ id, name: id, network, publishedAt: '', views, reach: views, likes, comments: 0, shares: 0, saves: 0 });
    const r = buildReport({ month: '2026-11', posts: [p('a', 'facebook', 1000, 50), p('b', 'instagram', 500, 100), p('c', 'facebook', 0, 0)], inbox: { threads: 4, replied: 3, firstResponseMins: [10, 30, 20], breached: 1 }, jobs: { delivered: 2, inProgress: 1 }, previous: { views: 1000, engagement: 100, posts: 2 } });
    expect(r.totals).toMatchObject({ posts: 3, views: 1500, engagement: 150, engagementRate: 10 });
    expect(r.change).toEqual({ views: 50, engagement: 50, posts: 50 });
    expect(r.byNetwork.facebook).toEqual({ posts: 2, views: 1000, engagement: 50 });
    expect(r.top[0]!.id).toBe('b');
    expect(r.inbox).toMatchObject({ replyRate: 75, medianFirstResponseMins: 20, slaBreached: 1 });
  });
});
