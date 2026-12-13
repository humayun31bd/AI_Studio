import { areasFor, type Actor } from '@ams/domain';

export type Area = 'studio' | 'portal' | 'admin';

/** Areas shown in this app. ARGG Publishers / author portal are out of scope and filtered out. */
export function navAreas(actor: Actor): Area[] {
  const out = areasFor(actor).filter((a): a is 'studio' | 'portal' => a === 'studio' || a === 'portal') as Area[];
  if (actor.roles.includes('admin')) out.push('admin');
  return out;
}
