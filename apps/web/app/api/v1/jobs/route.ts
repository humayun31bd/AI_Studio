import { prisma } from '@ams/db';
import { api, json } from '@/lib/api';

export const GET = api(async (actor, req) => {
  const url = new URL(req.url);
  const stage = url.searchParams.get('stage') ?? undefined;
  const status = url.searchParams.get('status') ?? undefined;
  const client = url.searchParams.get('client') ?? undefined;
  const isClient = actor.roles.includes('client') && !actor.roles.includes('admin');
  const items = await prisma.job.findMany({
    where: { orgId: actor.orgId, ...(stage ? { stage } : {}), ...(status ? { status } : {}), ...(isClient ? { clientId: actor.clientId ?? '__none__' } : client ? { clientId: client } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return json({ items });
});
