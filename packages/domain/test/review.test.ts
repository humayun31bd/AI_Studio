import { describe, expect, it } from 'vitest';
import { allApproved, approvalEvent, canComment, canDecide, canUploadVersion, decisionReasons, deliveryDays, formatTimecode, parseTimecode, roundKindFor } from '../src/review';
import { jobMachine, transition } from '../src';

describe('review rules', () => {
  it('maps job review stages to round kinds', () => {
    expect(roundKindFor('review.qa')).toBe('qa');
    expect(roundKindFor('review.internal_review')).toBe('internal');
    expect(roundKindFor('review.client_review')).toBe('client');
    expect(roundKindFor('production.producing')).toBeNull();
  });

  it('approval events exist in the job machine and need the decider roles', () => {
    const cases = [
      ['review.qa', approvalEvent('qa', false), 'reviewer'],
      ['review.internal_review', approvalEvent('internal', false), 'approver'],
      ['review.client_review', approvalEvent('client', false), 'client'],
    ] as const;
    for (const [from, ev, role] of cases) {
      const r = transition(jobMachine, from, ev, { id: 'u', orgId: 'o', roles: [role] }, { approvedAssetHash: 'h', internalJob: false });
      expect(r.from).toBe(from);
    }
    expect(approvalEvent('internal', true)).toBe('internal.final_approved');
  });

  it('only the right roles decide; admin cannot approve for the client', () => {
    expect(canDecide('qa', ['reviewer'])).toBe(true);
    expect(canDecide('qa', ['creator'])).toBe(false);
    expect(canDecide('internal', ['approver'])).toBe(true);
    expect(canDecide('client', ['admin'])).toBe(false);
    expect(canDecide('client', ['client'])).toBe(true);
  });

  it('clients comment only on client rounds', () => {
    expect(canComment('internal', ['client'])).toBe(false);
    expect(canComment('client', ['client'])).toBe(true);
    expect(canComment('qa', ['creator'])).toBe(true);
  });

  it('uploads allowed only while producing or after changes', () => {
    expect(canUploadVersion('production.producing')).toBe(true);
    expect(canUploadVersion('review.changes_requested')).toBe(true);
    expect(canUploadVersion('review.client_review')).toBe(false);
    expect(canUploadVersion('publish.scheduled')).toBe(false);
  });

  it('changes need a reason', () => {
    expect(decisionReasons('changes', 0)).toHaveLength(1);
    expect(decisionReasons('changes', 0, 'shorter intro')).toEqual([]);
    expect(decisionReasons('changes', 2)).toEqual([]);
    expect(decisionReasons('approve', 0)).toEqual([]);
  });

  it('allApproved needs every current version approved', () => {
    expect(allApproved([], new Set())).toBe(false);
    expect(allApproved([{ currentVersionId: 'a' }, { currentVersionId: null }], new Set(['a']))).toBe(false);
    expect(allApproved([{ currentVersionId: 'a' }, { currentVersionId: 'b' }], new Set(['a']))).toBe(false);
    expect(allApproved([{ currentVersionId: 'a' }, { currentVersionId: 'b' }], new Set(['a', 'b']))).toBe(true);
  });

  it('timecodes round-trip', () => {
    expect(formatTimecode(83_456)).toBe('01:23.5');
    expect(formatTimecode(3_723_000)).toBe('1:02:03.0');
    expect(formatTimecode(-5)).toBe('00:00.0');
    expect(parseTimecode('1:23.5')).toBe(83_500);
    expect(parseTimecode('01:02:03')).toBe(3_723_000);
    expect(parseTimecode('45')).toBe(45_000);
    expect(parseTimecode('a:1')).toBeNull();
    expect(parseTimecode('1:2:3:4')).toBeNull();
  });

  it('delivery days are clamped', () => {
    expect(deliveryDays('0')).toBe(1);
    expect(deliveryDays(500)).toBe(90);
    expect(deliveryDays('abc')).toBe(7);
    expect(deliveryDays(14)).toBe(14);
  });
});
