import { describe, expect, it } from 'vitest';
import { transition, TransitionError, findEdge, type MachineDef, type ActorRole } from '../src/state/engine';
import {
  MACHINES,
  jobMachine,
  taskMachine,
  publicationMachine,
  invoiceMachine,
  proofMachine,
  type JobGateCtx,
} from '../src/state/machines';

const god = { id: 'u1', roles: ['admin', 'system', 'client', 'author', 'account_manager', 'producer', 'creator', 'reviewer', 'approver', 'publisher', 'finance'] as ActorRole[] };

/** Contexts that satisfy every gate for each machine. */
const PASS: Record<string, unknown> = {
  job: {
    brief: { missingRequired: [], openQuestions: 0 },
    quote: { accepted: true, noCharge: false },
    slots: { required: 2, filled: 2, accepted: 2 },
    milestones: 4,
    deliverables: { total: 2, withCurrentAsset: 2, publishedOrCancelled: 2 },
    scriptApproved: true,
    approvedAssetHash: 'abc',
    reportSent: true,
    invoiceSettled: true,
    previousState: 'production.producing',
  } satisfies JobGateCtx,
  task: { actorId: 'u1', assigneeId: 'u1', reportToId: 'u1', hasRating: true, reworkComment: 'fix', submissionHasReport: true },
  publication: { assetSha256: 'h', approvedSha256: 'h' },
  invoice: { total: 100n, paidAfter: 100n },
  proposal: { hasLines: true },
  proof: { fileSha256: 'h', signedSha256: 'h' },
  order: { stockAvailable: true },
  post: { targets: 1, hasContent: true, ruleErrors: 0, actorClientId: 'c1', postClientId: 'c1', comment: 'fix', scheduledAt: new Date(), contentHash: 'h', approvedHash: 'h' },
};

describe('every allowed and every forbidden transition', () => {
  for (const [name, def] of Object.entries(MACHINES) as [string, MachineDef<string, string, any>][]) {
    describe(name, () => {
      for (const state of def.states) {
        for (const event of def.events) {
          const edge = findEdge(def, state, event);
          // internal.approved vs internal.final_approved are mutually exclusive by internalJob flag
          const ctx = { ...(PASS[name] as object), internalJob: event === 'internal.final_approved' };
          if (edge) {
            it(`${state} --${event}--> allowed`, () => {
              const r = transition(def, state, event, god, ctx);
              expect(def.states).toContain(r.to);
            });
          } else {
            it(`${state} --${event}--> forbidden`, () => {
              expect(() => transition(def, state, event, god, ctx)).toThrowError(TransitionError);
            });
          }
        }
      }
    });
  }
});

describe('job gates and happy path', () => {
  const ctx = { ...(PASS.job as JobGateCtx) };
  it('walks brief to closed with the changes_requested loop', () => {
    const path: [string, string, ActorRole][] = [
      ['submit', 'brief.submitted', 'client'],
      ['quote.sent', 'brief.quoted', 'account_manager'],
      ['quote.accepted', 'assignment.planning', 'client'],
      ['team.assigned', 'assignment.assigned', 'producer'],
      ['team.confirmed', 'production.scripting', 'producer'],
      ['script.submitted', 'production.script_review', 'creator'],
      ['script.approved', 'production.producing', 'approver'],
      ['production.complete', 'production.ready_for_review', 'creator'],
      ['ready_for_review', 'review.qa', 'system'],
      ['qa.passed', 'review.internal_review', 'reviewer'],
      ['internal.approved', 'review.client_review', 'approver'],
      ['changes_requested', 'review.changes_requested', 'client'],
      ['rework.started', 'production.producing', 'producer'],
      ['production.complete', 'production.ready_for_review', 'creator'],
      ['ready_for_review', 'review.qa', 'system'],
      ['qa.passed', 'review.internal_review', 'reviewer'],
      ['internal.approved', 'review.client_review', 'approver'],
      ['client.approved', 'publish.scheduled', 'client'],
      ['published', 'publish.published', 'system'],
      ['invoiced', 'publish.invoiced', 'finance'],
      ['close', 'publish.closed', 'account_manager'],
    ];
    let s: any = 'brief.draft';
    for (const [ev, to, role] of path) {
      s = transition(jobMachine, s, ev as any, { id: 'x', roles: [role] }, ctx).to;
      expect(s).toBe(to);
    }
  });

  it('quote gate blocks unaccepted quote', () => {
    expect(() =>
      transition(jobMachine, 'brief.quoted', 'quote.accepted', god, { quote: { accepted: false, noCharge: false } }),
    ).toThrow(/gate failed/);
    expect(
      transition(jobMachine, 'brief.quoted', 'quote.accepted', god, { quote: { accepted: false, noCharge: true } }).to,
    ).toBe('assignment.planning');
  });

  it('production gate blocks until every deliverable has an asset', () => {
    try {
      transition(jobMachine, 'production.producing', 'production.complete', god, {
        scriptApproved: true,
        deliverables: { total: 3, withCurrentAsset: 2, publishedOrCancelled: 0 },
      });
      expect.fail();
    } catch (e) {
      expect((e as TransitionError).reasons).toContain('not every deliverable has a current asset version');
    }
  });

  it('assignment gate needs accepted slots and milestones', () => {
    expect(() =>
      transition(jobMachine, 'assignment.assigned', 'team.confirmed', god, { slots: { required: 2, filled: 2, accepted: 1 }, milestones: 1 }),
    ).toThrow(TransitionError);
    expect(() =>
      transition(jobMachine, 'assignment.assigned', 'team.confirmed', god, { slots: { required: 2, filled: 2, accepted: 2 }, milestones: 0 }),
    ).toThrow(TransitionError);
  });

  it('admin cannot fire client.approved', () => {
    expect(() => transition(jobMachine, 'review.client_review', 'client.approved', { id: 'a', roles: ['admin'] }, ctx)).toThrow(
      /cannot fire/,
    );
  });

  it('hold and resume return to previous state', () => {
    const held = transition(jobMachine, 'review.qa', 'hold', { id: 'a', roles: ['account_manager'] }, {}).to;
    expect(held).toBe('on_hold');
    expect(transition(jobMachine, 'on_hold', 'resume', { id: 'a', roles: ['account_manager'] }, { previousState: 'review.qa' }).to).toBe(
      'review.qa',
    );
  });

  it('creator cannot cancel', () => {
    expect(() => transition(jobMachine, 'review.qa', 'cancel', { id: 'c', roles: ['creator'] }, {})).toThrow(/cannot fire/);
  });

  it('close gate requires paid invoice and sent report', () => {
    expect(() =>
      transition(jobMachine, 'publish.invoiced', 'close', god, { ...ctx, invoiceSettled: false }),
    ).toThrow(TransitionError);
  });
});

describe('task loop (2a)', () => {
  const emp = { id: 'emp', roles: ['creator'] as ActorRole[] };
  const boss = { id: 'boss', roles: ['producer'] as ActorRole[] };
  const base = { assigneeId: 'emp', reportToId: 'boss', reportToManagerId: 'bigboss' };

  it('assign -> accept -> start -> submit -> rework -> resubmit -> verify -> close', () => {
    let s: any = 'client_requested';
    s = transition(taskMachine, s, 'assign', boss, { ...base, actorId: 'boss' }).to;
    s = transition(taskMachine, s, 'accept', emp, { ...base, actorId: 'emp' }).to;
    s = transition(taskMachine, s, 'start', emp, { ...base, actorId: 'emp' }).to;
    s = transition(taskMachine, s, 'submit', emp, { ...base, actorId: 'emp', submissionHasReport: true }).to;
    s = transition(taskMachine, s, 'rework', boss, { ...base, actorId: 'boss', reworkComment: 'tighten intro' }).to;
    expect(s).toBe('rework');
    s = transition(taskMachine, s, 'start', emp, { ...base, actorId: 'emp' }).to;
    s = transition(taskMachine, s, 'submit', emp, { ...base, actorId: 'emp', submissionHasReport: true }).to;
    s = transition(taskMachine, s, 'verify', boss, { ...base, actorId: 'boss', hasRating: true }).to;
    s = transition(taskMachine, s, 'close', boss, { ...base, actorId: 'boss', hasRating: true }).to;
    expect(s).toBe('closed');
  });

  it('only report_to or their manager verifies', () => {
    expect(() => transition(taskMachine, 'submitted', 'verify', emp, { ...base, actorId: 'emp', hasRating: true })).toThrow(
      TransitionError,
    );
    expect(
      transition(taskMachine, 'submitted', 'verify', boss, { ...base, actorId: 'bigboss', hasRating: true }).to,
    ).toBe('verified');
  });

  it('verify requires rating, rework requires comment', () => {
    expect(() => transition(taskMachine, 'submitted', 'verify', boss, { ...base, actorId: 'boss' })).toThrow(/gate/);
    expect(() => transition(taskMachine, 'submitted', 'rework', boss, { ...base, actorId: 'boss', reworkComment: ' ' })).toThrow(/gate/);
  });

  it('client cannot act on tasks via staff edges', () => {
    expect(() => transition(taskMachine, 'client_requested', 'assign', { id: 'c', roles: ['client'] }, { assigneeId: 'x' })).toThrow(
      /cannot fire/,
    );
  });
});

describe('other machines', () => {
  it('publication refuses a hash that differs from the approved one', () => {
    expect(() =>
      transition(publicationMachine, 'draft', 'schedule', god, { assetSha256: 'a', approvedSha256: 'b' }),
    ).toThrow(/gate/);
  });
  it('invoice partial then full payment', () => {
    const s1 = transition(invoiceMachine, 'issued', 'payment', god, { total: 1000n, paidAfter: 400n }).to;
    expect(s1).toBe('partially_paid');
    expect(transition(invoiceMachine, s1, 'payment', god, { total: 1000n, paidAfter: 1000n }).to).toBe('paid');
  });
  it('proof print approval requires matching hash and author', () => {
    expect(() =>
      transition(proofMachine, 'in_review', 'approve_for_print', { id: 'a', roles: ['admin'] }, { fileSha256: 'h', signedSha256: 'h' }),
    ).toThrow(/cannot fire/);
    expect(() =>
      transition(proofMachine, 'in_review', 'approve_for_print', { id: 'a', roles: ['author'] }, { fileSha256: 'h', signedSha256: 'x' }),
    ).toThrow(/gate/);
  });
});
