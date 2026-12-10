import { prisma } from '@ams/db';
import { api, json } from '@/lib/api';
import { createBrief } from '@/lib/services';

export const POST = api(async (actor, req) => json(await createBrief(actor, await req.json())), 201);

export const GET = api(async (actor, req) => {
  const url = new URL(req.url);
  const status = url.searchParams.get('status') ?? undefined;
  const cursor = url.searchParams.get('cursor') ?? undefined;
  const where = { orgId: actor.orgId, ...(status ? { status } : {}), ...(actor.roles.includes('client') && !actor.roles.includes('admin') ? { clientId: actor.clientId ?? '__none__' } : {}) };
  const items = await prisma.brief.findMany({ where, take: 50, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}), orderBy: { createdAt: 'desc' }, include: { deliverables: true } });
  return json({ items, nextCursor: items.length === 50 ? items[49]!.id : null });
});
