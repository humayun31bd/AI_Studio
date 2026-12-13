import { describe, expect, it } from 'vitest';
import { transition, TransitionError } from '../src/state/engine';
import { postMachine, checkPost, bestHours, nextSlot, postContentKey, DEFAULT_BEST_HOURS, type PostCtx } from '../src/social';

const am = { id: 'am', roles: ['account_manager' as const] };
const client = { id: 'cl', roles: ['client' as const] };
const creator = { id: 'cr', roles: ['creator' as const] };
function expectReason(fn: () => unknown, re: RegExp) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(TransitionError);
    expect((e as TransitionError).reasons.join(' | ')).toMatch(re);
    return;
  }
  throw new Error('expected TransitionError');
}
const ok: PostCtx = { targets: 1, hasContent: true, ruleErrors: 0 };

describe('postMachine gates', () => {
  it('submit needs targets, content and no rule errors', () => {
    expectReason(() => transition(postMachine, 'draft', 'submit', creator, { ...ok, targets: 0 }), /at least one account/);
    expect(() => transition(postMachine, 'draft', 'submit', creator, { ...ok, hasContent: false })).toThrowError(TransitionError);
    expect(() => transition(postMachine, 'draft', 'submit', creator, { ...ok, ruleErrors: 2 })).toThrowError(TransitionError);
    expect(transition(postMachine, 'draft', 'submit', creator, ok).to).toBe('in_review');
  });
  it('approve routes to client review only when the client must approve', () => {
    expect(transition(postMachine, 'in_review', 'approve', am, ok).to).toBe('approved');
    expect(transition(postMachine, 'in_review', 'approve', am, { ...ok, needsClientApproval: true }).to).toBe('client_review');
  });
  it('creator cannot approve their own post', () => {
    expect(() => transition(postMachine, 'in_review', 'approve', creator, ok)).toThrowError(TransitionError);
  });
  it('only the owning client approves; staff cannot sign for the client', () => {
    expectReason(() => transition(postMachine, 'client_review', 'client_approve', client, { actorClientId: 'x', postClientId: 'y' }), /only this client/);
    expect(() => transition(postMachine, 'client_review', 'client_approve', am, { actorClientId: 'y', postClientId: 'y' })).toThrowError(TransitionError);
    expect(transition(postMachine, 'client_review', 'client_approve', client, { actorClientId: 'y', postClientId: 'y' }).to).toBe('approved');
  });
  it('request changes needs a comment', () => {
    expectReason(() => transition(postMachine, 'client_review', 'request_changes', client, { comment: ' ' }), /comment/);
    expect(transition(postMachine, 'client_review', 'request_changes', client, { comment: 'ছবি বদলান' }).to).toBe('changes_requested');
  });
  it('schedule is locked to the approved content', () => {
    const at = new Date();
    expectReason(() => transition(postMachine, 'approved', 'schedule', am, { scheduledAt: at, contentHash: 'b', approvedHash: 'a' }), /changed after approval/);
    expectReason(() => transition(postMachine, 'approved', 'schedule', am, { contentHash: 'a', approvedHash: 'a' }), /date/);
    expect(transition(postMachine, 'approved', 'schedule', am, { scheduledAt: at, contentHash: 'a', approvedHash: 'a' }).to).toBe('scheduled');
  });
  it('only the system publishes', () => {
    expect(() => transition(postMachine, 'scheduled', 'start', am, {})).toThrowError(TransitionError);
  });
});

describe('checkPost platform rules', () => {
  const img = { type: 'image' as const, mime: 'image/jpeg' };
  const vid = (d?: number) => ({ type: 'video' as const, durationS: d });

  it('instagram needs media and limits hashtags and length', () => {
    expect(checkPost('instagram', { text: 'hi', media: [] }).errors).toContain('Instagram needs an image or video');
    const tags = Array.from({ length: 31 }, (_, i) => `#ট্যাগ${i}`).join(' ');
    expect(checkPost('instagram', { text: tags, media: [img] }).errors.join()).toMatch(/30 hashtags/);
    expect(checkPost('instagram', { text: 'x'.repeat(2201), media: [img] }).errors.join()).toMatch(/max 2200/);
    expect(checkPost('instagram', { text: 'ok #a #b', media: [img] }).errors).toEqual([]);
  });
  it('instagram reel length and 24h cap', () => {
    expect(checkPost('instagram', { text: '', media: [vid(2)] }).errors.join()).toMatch(/shorter/);
    expect(checkPost('instagram', { text: '', media: [vid(901)] }).errors.join()).toMatch(/longer/);
    expect(checkPost('instagram', { text: '', media: [vid(30)] }, { postsLast24h: 100 }).errors.join()).toMatch(/100 API posts/);
    expect(checkPost('instagram', { text: '', media: [vid(30)] }, { postsLast24h: 95 }).warnings.join()).toMatch(/close to/);
    expect(checkPost('instagram', { text: '', media: [{ type: 'image', mime: 'image/png' }] }).warnings.join()).toMatch(/JPEG/);
  });
  it('youtube needs one video and a clean title', () => {
    expect(checkPost('youtube', { text: '', media: [img] }).errors.join()).toMatch(/exactly one video/);
    expect(checkPost('youtube', { text: '', media: [vid(60)] }).errors.join()).toMatch(/title required/);
    expect(checkPost('youtube', { text: '', title: 'a<b', media: [vid(60)] }).errors.join()).toMatch(/< or >/);
    expect(checkPost('youtube', { text: '', title: 't'.repeat(101), media: [vid(60)] }).errors.join()).toMatch(/max 100/);
    const r = checkPost('youtube', { text: 'desc', title: 'ঈদ অফার', media: [vid(60)] });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join()).toMatch(/Short/);
  });
  it('tiktok media rules and audit warning', () => {
    expect(checkPost('tiktok', { text: '', media: [] }).errors.join()).toMatch(/video or photos/);
    expect(checkPost('tiktok', { text: '', media: [vid(10), img] }).errors.join()).toMatch(/mix/);
    expect(checkPost('tiktok', { text: '', media: [vid(601)] }).errors.join()).toMatch(/longer than 10 min/);
    expect(checkPost('tiktok', { text: '', media: [vid(10)] }).warnings.join()).toMatch(/private/);
    expect(checkPost('tiktok', { text: '', media: [vid(10)] }, { tiktokAudited: true }).warnings).toEqual([]);
  });
  it('facebook needs text or media', () => {
    expect(checkPost('facebook', { text: ' ', media: [] }).errors.length).toBe(1);
    expect(checkPost('facebook', { text: 'শুভ সকাল', media: [] }).errors).toEqual([]);
    expect(checkPost('facebook', { text: '', media: [vid(), img] }).errors.join()).toMatch(/mix/);
  });
  it('AI disclosure and first comment warnings', () => {
    expect(checkPost('instagram', { text: '', media: [img], aiGenerated: true }).warnings.join()).toMatch(/AI content label/);
    expect(checkPost('youtube', { text: '', title: 't', media: [vid(300)], firstComment: 'x' }).warnings.join()).toMatch(/first comment/);
  });
});

describe('best time to post', () => {
  const at = (h: number, day = 1) => new Date(Date.UTC(2026, 11, day, h - 6, 0, 0)); // local hour h at UTC+6
  it('falls back to Bangladesh defaults without history', () => {
    expect(bestHours([])).toEqual([...DEFAULT_BEST_HOURS]);
  });
  it('ranks hours with >= 3 posts by engagement rate', () => {
    const h = [10, 10, 10].map((_, i) => ({ publishedAt: at(10, i + 1), engagement: 50, reach: 100 }))
      .concat([1, 2, 3].map((d) => ({ publishedAt: at(18, d), engagement: 10, reach: 100 })))
      .concat([{ publishedAt: at(7), engagement: 999, reach: 100 }]);
    expect(bestHours(h)).toEqual([10, 18, 21]);
  });
  it('nextSlot picks the next matching local hour at least 15 min ahead', () => {
    const now = at(20, 5); // 20:00 local
    expect(nextSlot(now, [21, 13]).toISOString()).toBe(at(21, 5).toISOString());
    const late = new Date(at(21, 5).getTime() - 5 * 60_000); // 20:55 local
    expect(nextSlot(late, [21, 13]).toISOString()).toBe(at(13, 6).toISOString());
  });
});

describe('postContentKey', () => {
  it('is order independent for targets and sensitive to edits', () => {
    const a = postContentKey({ text: 'x', media: [{ key: 'k' }], targets: [{ accountId: '1' }, { accountId: '2', text: 'y' }] });
    const b = postContentKey({ text: 'x', media: [{ key: 'k' }], targets: [{ accountId: '2', text: 'y' }, { accountId: '1' }] });
    const c = postContentKey({ text: 'x!', media: [{ key: 'k' }], targets: [{ accountId: '1' }, { accountId: '2', text: 'y' }] });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
