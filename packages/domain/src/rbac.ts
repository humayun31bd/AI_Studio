/** Roles from spec "Roles" table. */
export const ROLES = [
  'client',
  'account_manager',
  'producer',
  'creator', // writer / scriptwriter / editor / designer / voice
  'reviewer',
  'approver',
  'publisher',
  'finance',
  'author',
  'admin',
] as const;
export type Role = (typeof ROLES)[number];

/** Seed list of the 11 spec roles (creator split into writer + editor for seeding labels). */
export const SEED_ROLES: { key: string; rbac: Role; name_en: string; name_bn: string }[] = [
  { key: 'client', rbac: 'client', name_en: 'Client', name_bn: 'ক্লায়েন্ট' },
  { key: 'account_manager', rbac: 'account_manager', name_en: 'Account Manager', name_bn: 'অ্যাকাউন্ট ম্যানেজার' },
  { key: 'producer', rbac: 'producer', name_en: 'Producer', name_bn: 'প্রযোজক' },
  { key: 'writer', rbac: 'creator', name_en: 'Writer / Scriptwriter', name_bn: 'লেখক / স্ক্রিপ্টরাইটার' },
  { key: 'editor', rbac: 'creator', name_en: 'Editor / Designer / Voice', name_bn: 'এডিটর / ডিজাইনার / ভয়েস' },
  { key: 'reviewer', rbac: 'reviewer', name_en: 'Reviewer (QA)', name_bn: 'রিভিউয়ার (QA)' },
  { key: 'approver', rbac: 'approver', name_en: 'Approver', name_bn: 'অনুমোদনকারী' },
  { key: 'publisher', rbac: 'publisher', name_en: 'Publisher / Social Manager', name_bn: 'পাবলিশার / সোশ্যাল ম্যানেজার' },
  { key: 'finance', rbac: 'finance', name_en: 'Finance', name_bn: 'ফাইন্যান্স' },
  { key: 'author', rbac: 'author', name_en: 'Author (ARGG)', name_bn: 'লেখক (ARGG)' },
  { key: 'admin', rbac: 'admin', name_en: 'Admin', name_bn: 'অ্যাডমিন' },
];

export type Action =
  | 'brief.edit'
  | 'quote.accept'
  | 'team.assign'
  | 'task.assign'
  | 'script.edit'
  | 'asset.upload'
  | 'review.qa'
  | 'review.internal_approve'
  | 'review.client_approve'
  | 'publish.schedule'
  | 'invoice.issue'
  | 'payment.record'
  | 'proof.approve_for_print'
  | 'royalty.view'
  | 'job.hold_cancel'
  | 'studio.access'
  | 'publishers.access'
  | 'portal.access'
  | 'author_portal.access';

/** 'all' = any resource in org; 'own' = resource owned by actor (client/author); 'assigned' = actor assigned. */
type Scope = 'all' | 'own' | 'assigned';

export const PERMISSION_MATRIX: Record<Action, Partial<Record<Role, Scope>>> = {
  'brief.edit': { client: 'own', account_manager: 'all', admin: 'all' },
  'quote.accept': { client: 'own', author: 'own', admin: 'all' },
  'team.assign': { account_manager: 'all', producer: 'all', admin: 'all' },
  'task.assign': { account_manager: 'all', producer: 'all', admin: 'all' },
  'script.edit': { creator: 'assigned', admin: 'all' },
  'asset.upload': { creator: 'assigned', admin: 'all' },
  'review.qa': { reviewer: 'all', approver: 'all', admin: 'all' },
  'review.internal_approve': { reviewer: 'all', approver: 'all', admin: 'all' },
  // Admin cannot sign on a client's behalf (spec rule).
  'review.client_approve': { client: 'own' },
  'publish.schedule': { publisher: 'all', admin: 'all' },
  'invoice.issue': { finance: 'all', admin: 'all' },
  'payment.record': { finance: 'all', admin: 'all' },
  // Admin may only mark "approved offline" through a separate action; author signs.
  'proof.approve_for_print': { author: 'own', admin: 'all' },
  'royalty.view': { finance: 'all', author: 'own', admin: 'all' },
  'job.hold_cancel': { account_manager: 'all', admin: 'all' },
  'studio.access': {
    account_manager: 'all', producer: 'all', creator: 'all', reviewer: 'all', approver: 'all',
    publisher: 'all', finance: 'all', admin: 'all',
  },
  'publishers.access': { account_manager: 'all', producer: 'all', finance: 'all', publisher: 'all', admin: 'all' },
  'portal.access': { client: 'all', admin: 'all' },
  'author_portal.access': { author: 'all', admin: 'all' },
};

export interface Actor {
  id: string;
  orgId: string;
  roles: Role[];
  clientId?: string | null;
  authorId?: string | null;
}

export interface Resource {
  orgId: string;
  clientId?: string | null;
  authorId?: string | null;
  assigneeIds?: string[];
}

export function can(actor: Actor, action: Action, resource?: Resource): boolean {
  if (resource && resource.orgId !== actor.orgId) return false;
  const rule = PERMISSION_MATRIX[action];
  for (const role of actor.roles) {
    const scope = rule[role];
    if (!scope) continue;
    if (scope === 'all') return true;
    if (!resource) continue;
    if (scope === 'own') {
      if (role === 'client' && actor.clientId && resource.clientId === actor.clientId) return true;
      if (role === 'author' && actor.authorId && resource.authorId === actor.authorId) return true;
    }
    if (scope === 'assigned' && resource.assigneeIds?.includes(actor.id)) return true;
  }
  return false;
}

export function assertCan(actor: Actor, action: Action, resource?: Resource): void {
  if (!can(actor, action, resource)) throw new ForbiddenError(action);
}

export class ForbiddenError extends Error {
  constructor(public action: string) {
    super(`Forbidden: ${action}`);
  }
}

/** Which top-level areas a user sees in navigation. */
export function areasFor(actor: Actor): ('studio' | 'publishers' | 'portal' | 'author')[] {
  const out: ('studio' | 'publishers' | 'portal' | 'author')[] = [];
  if (can(actor, 'studio.access')) out.push('studio');
  if (can(actor, 'publishers.access')) out.push('publishers');
  if (can(actor, 'portal.access')) out.push('portal');
  if (can(actor, 'author_portal.access')) out.push('author');
  return out;
}
