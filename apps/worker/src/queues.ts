import { prisma, enqueueJob, type QueueName } from '@ams/db';

export type { QueueName };
export const enqueue = (queue: QueueName, name: string, data: object, opts?: { runAt?: Date; dedupeKey?: string }) =>
  enqueueJob(prisma, queue, name, data, opts);
