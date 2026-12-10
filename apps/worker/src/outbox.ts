import { prisma, enqueueJob } from '@ams/db';
import { log } from './log';

/** Transactional outbox drainer: moves committed domain events into queue_jobs (idempotent by event id). */
export async function drainOutbox(batch = 100): Promise<number> {
  const events = await prisma.outboxEvent.findMany({ where: { publishedAt: null }, orderBy: { createdAt: 'asc' }, take: batch });
  for (const e of events) {
    try {
      await prisma.$transaction(async (tx) => {
        await enqueueJob(tx, 'events', e.type, { id: e.id, orgId: e.orgId, type: e.type, entity: e.entity, entityId: e.entityId, payload: e.payload }, { dedupeKey: `outbox:${e.id}` });
        await tx.outboxEvent.update({ where: { id: e.id }, data: { publishedAt: new Date(), attempts: { increment: 1 } } });
      });
    } catch (err) {
      log.error({ err, id: e.id }, 'outbox publish failed');
    }
  }
  return events.length;
}
