import { auth } from '@/auth';
import { redirect } from 'next/navigation';
import type { TxActor } from '@ams/db';
import type { Actor } from '@ams/domain';
import { headers } from 'next/headers';

export type SessionActor = Actor & TxActor;

/** Current user as a domain actor; every query must be scoped by actor.orgId (rule 3). */
export async function getActor(): Promise<SessionActor | null> {
  const s = await auth();
  if (!s?.user?.id) return null;
  const h = await headers();
  return {
    id: s.user.id,
    orgId: s.user.orgId,
    roles: s.user.roles,
    clientId: s.user.clientId,
    authorId: s.user.authorId,
    ip: h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '127.0.0.1',
  };
}

export async function requireActor(locale = 'bn'): Promise<SessionActor> {
  const a = await getActor();
  if (!a) redirect(`/${locale}/login`);
  return a;
}
