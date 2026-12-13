import { areasFor, type Actor } from '@ams/domain';

export type Area = 'studio' | 'portal' | 'business' | 'admin';

/** Areas shown in this app. ARGG Publishers / author portal are out of scope and filtered out. */
export function navAreas(actor: Actor): Area[] {
  const out = areasFor(actor).filter((a): a is 'studio' | 'portal' => a === 'studio' || a === 'portal') as Area[];
  if (canBusiness(actor)) out.push('business');
  if (actor.roles.includes('admin')) out.push('admin');
  return out;
}

/** Orders, income, expenses and P&L: admin, finance, account manager. */
export function canBusiness(actor: Pick<Actor, 'roles'>): boolean {
  return actor.roles.some((r) => r === 'admin' || r === 'finance' || r === 'account_manager');
}
