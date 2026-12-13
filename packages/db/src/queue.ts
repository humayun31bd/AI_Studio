import type { Prisma, PrismaClient } from '@prisma/client';

export type QueueName = 'health' | 'events' | 'ai' | 'render' | 'publish' | 'metrics' | 'pdf' | 'notify' | 'cron' | 'inbox';

type Db = PrismaClient | Prisma.TransactionClient;

/** Enqueue a job in Postgres (no Redis). dedupeKey makes enqueue idempotent. */
export async function enqueueJob(
  db: Db,
  queue: QueueName,
  name: string,
  data: object,
  opts: { runAt?: Date; dedupeKey?: string; maxAttempts?: number } = {},
) {
  const row = { queue, name, data: data as Prisma.InputJsonValue, runAt: opts.runAt ?? new Date(), maxAttempts: opts.maxAttempts ?? 3 };
  if (opts.dedupeKey) {
    return db.queueJob.upsert({ where: { dedupeKey: opts.dedupeKey }, update: {}, create: { ...row, dedupeKey: opts.dedupeKey } });
  }
  return db.queueJob.create({ data: row });
}

export interface ClaimedJob {
  id: string;
  queue: string;
  name: string;
  data: unknown;
  attempts: number;
  max_attempts: number;
}

/** Atomically claim up to `limit` due jobs. Stale running jobs (crashed worker) are reclaimed after 10 min. */
export async function claimJobs(db: PrismaClient, queues: QueueName[], limit = 5): Promise<ClaimedJob[]> {
  return db.$queryRawUnsafe<ClaimedJob[]>(
    `UPDATE queue_jobs SET status = 'running', locked_at = now(), attempts = attempts + 1, updated_at = now()
     WHERE id IN (
       SELECT id FROM queue_jobs
       WHERE queue = ANY($1::text[]) AND run_at <= now()
         AND (status = 'queued' OR (status = 'running' AND locked_at < now() - interval '10 minutes'))
       ORDER BY run_at
       FOR UPDATE SKIP LOCKED
       LIMIT $2)
     RETURNING id, queue, name, data, attempts, max_attempts`,
    queues,
    limit,
  );
}

export async function completeJob(db: PrismaClient, id: string, result?: unknown) {
  await db.queueJob.update({ where: { id }, data: { status: 'done', lockedAt: null, result: (result ?? null) as Prisma.InputJsonValue } });
}

/** Failure with exponential backoff (5s, 10s, 20s...) until maxAttempts. */
export async function failJob(db: PrismaClient, job: ClaimedJob, err: unknown) {
  const final = job.attempts >= job.max_attempts;
  await db.queueJob.update({
    where: { id: job.id },
    data: {
      status: final ? 'failed' : 'queued',
      lockedAt: null,
      lastError: String((err as Error)?.message ?? err).slice(0, 2000),
      runAt: new Date(Date.now() + 5000 * 2 ** (job.attempts - 1)),
    },
  });
}
