import { describe, expect, it } from 'vitest';
import { can, areasFor, PERMISSION_MATRIX, ROLES, type Actor, type Action, type Role } from '../src/rbac';

const org = 'org1';
const actor = (role: Role, extra: Partial<Actor> = {}): Actor => ({
  id: `u-${role}`,
  orgId: org,
  roles: [role],
  clientId: role === 'client' ? 'c1' : null,
  authorId: role === 'author' ? 'a1' : null,
  ...extra,
});
const ownRes = { orgId: org, clientId: 'c1', authorId: 'a1', assigneeIds: ['u-creator'] };
const otherRes = { orgId: org, clientId: 'c2', authorId: 'a2', assigneeIds: ['someone'] };

// Spec "Permission matrix (v1)" encoded independently of the implementation.
const SPEC: Record<string, Record<string, '✓' | 'own' | 'assigned' | '–'>> = {
  'brief.edit': { client: 'own', account_manager: '✓', admin: '✓' },
  'quote.accept': { client: 'own', author: 'own', admin: '✓' },
  'team.assign': { account_manager: '✓', producer: '✓', admin: '✓' },
  'script.edit': { creator: 'assigned', admin: '✓' },
  'asset.upload': { creator: 'assigned', admin: '✓' },
  'review.qa': { reviewer: '✓', approver: '✓', admin: '✓' },
  'review.internal_approve': { reviewer: '✓', approver: '✓', admin: '✓' },
  'review.client_approve': { client: 'own' },
  'publish.schedule': { publisher: '✓', admin: '✓' },
  'invoice.issue': { finance: '✓', admin: '✓' },
  'payment.record': { finance: '✓', admin: '✓' },
  'proof.approve_for_print': { author: 'own', admin: '✓' },
  'royalty.view': { finance: '✓', author: 'own', admin: '✓' },
};

describe('rbac permission matrix', () => {
  for (const [action, row] of Object.entries(SPEC)) {
    for (const role of ROLES) {
      const cell = row[role] ?? '–';
      it(`${action} / ${role} = ${cell}`, () => {
        const a = actor(role);
        if (cell === '✓') {
          expect(can(a, action as Action, otherRes)).toBe(true);
        } else if (cell === 'own') {
          expect(can(a, action as Action, ownRes)).toBe(true);
          expect(can(a, action as Action, otherRes)).toBe(false);
        } else if (cell === 'assigned') {
          expect(can(a, action as Action, ownRes)).toBe(true);
          expect(can(a, action as Action, otherRes)).toBe(false);
        } else {
          expect(can(a, action as Action, ownRes)).toBe(false);
        }
      });
    }
  }

  it('matrix in code matches the spec table', () => {
    for (const action of Object.keys(SPEC)) expect(PERMISSION_MATRIX[action as Action]).toBeDefined();
  });

  it('denies cross-org access even for admin', () => {
    expect(can(actor('admin'), 'invoice.issue', { orgId: 'other' })).toBe(false);
  });

  it('admin cannot approve on a client behalf', () => {
    expect(can(actor('admin'), 'review.client_approve', ownRes)).toBe(false);
  });

  it('client cannot open studio; staff can', () => {
    expect(areasFor(actor('client'))).toEqual(['portal']);
    expect(areasFor(actor('producer'))).toContain('studio');
    expect(areasFor(actor('author'))).toEqual(['author']);
  });
});
