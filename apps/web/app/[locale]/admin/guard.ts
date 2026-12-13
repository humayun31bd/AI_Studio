import { redirect } from 'next/navigation';
import { getActor } from '@/lib/session';

/** Admin area gate: middleware already blocks non-admins; this re-checks inside every page and action. */
export async function requireAdmin(locale = 'bn') {
  const a = await getActor();
  if (!a) redirect(`/${locale}/login`);
  if (!a.roles.includes('admin')) redirect(`/${locale}/forbidden`);
  return a;
}

/** Roles assignable in this app (ARGG Publishers author role is out of scope). */
export const HIDDEN_ROLE_KEYS = ['author'];
