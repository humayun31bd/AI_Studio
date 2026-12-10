import { prisma } from '@ams/db';
import { api, json } from '@/lib/api';

export const GET = api<{ id: string }>(async (actor, _req, { id }) => {
  const run = await prisma.aiRun.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  return json({ id: run.id, agent: run.agent, status: run.status, output: run.output, error: run.error, costUsd: run.costUsd.toString(), model: run.model });
});
