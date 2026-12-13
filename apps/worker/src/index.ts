import { prisma, claimJobs, completeJob, failJob, type QueueName } from '@ams/db';
import { drainOutbox } from './outbox';
import { enqueue } from './queues';
import { aiProcessor, cronProcessor, eventProcessor, type AiJobData, type DomainEvent } from './processors';
import { publishPublication, pullMetrics } from './social';
import { applySettings } from '@ams/channels';
import { runRender } from './production';
import { applyStatuses, generateReport, ingestEvents, sendQueued } from './inbox';
import type { InboundEvent } from '@ams/channels';
import { log } from './log';

export interface WorkJob<T = unknown> {
  id: string;
  name: string;
  data: T;
  attempts?: number;
  maxAttempts?: number;
}

async function inboxJob(j: WorkJob<any>) {
  switch (j.name) {
    case 'ingest':
      return ingestEvents((j.data.events as InboundEvent[]).map((e) => ({ ...e, at: new Date(e.at) })));
    case 'statuses':
      return applyStatuses(j.data.body);
    case 'send':
      return sendQueued(j.data.messageId, j.attempts ?? 1, j.maxAttempts ?? 3);
    case 'report':
      return generateReport(j.data.orgId, j.data.clientId, j.data.month, { by: j.data.by });
    default:
      throw new Error(`unknown inbox job ${j.name}`);
  }
}

const HANDLERS: Partial<Record<QueueName, (j: WorkJob<any>) => Promise<unknown>>> = {
  health: async (j) => ({ ok: true, at: new Date().toISOString(), echo: j.data }),
  events: (j: WorkJob<DomainEvent>) => eventProcessor(j),
  ai: (j: WorkJob<AiJobData>) => aiProcessor(j),
  cron: (j) => cronProcessor(j),
  publish: (j: WorkJob<{ publicationId: string }>) => publishPublication(j.data.publicationId),
  metrics: (j: WorkJob<{ publicationId: string }>) => pullMetrics(j.data.publicationId),
  render: (j: WorkJob<{ renderJobId: string }>) => runRender(j.data.renderJobId),
  inbox: inboxJob,
};
const QUEUES = Object.keys(HANDLERS) as QueueName[];

/** Cron schedules (interval in ms). Each tick enqueues one job per slot via dedupe key. */
const SCHEDULES: { name: string; everyMs: number }[] = [
  { name: 'auto-accept', everyMs: 15 * 60_000 },
  { name: 'verify-reminders', everyMs: 30 * 60_000 },
  { name: 'recompute-ratings', everyMs: 24 * 3600_000 },
  { name: 'social-due', everyMs: 60_000 },
  { name: 'social-metrics', everyMs: 3 * 3600_000 },
  { name: 'inbox-youtube', everyMs: 10 * 60_000 },
  { name: 'monthly-reports', everyMs: 6 * 3600_000 },
  { name: 'telegram-forward', everyMs: 60_000 },
];

async function scheduleCron() {
  const now = Date.now();
  for (const s of SCHEDULES) {
    const slot = Math.floor(now / s.everyMs);
    await enqueue('cron', s.name, {}, { dedupeKey: `cron:${s.name}:${slot}` });
  }
}

let stopping = false;

/** Heavy ffmpeg work gets its own lane (concurrency RENDER_CONCURRENCY, default 1) so renders never delay publishing. */
const SLOW: QueueName[] = ['render'];
const FAST = QUEUES.filter((q) => !SLOW.includes(q));

async function loop(queues: QueueName[], limit: number, withOutbox: boolean) {
  while (!stopping) {
    let worked = 0;
    try {
      if (withOutbox) await drainOutbox();
      await applySettings(prisma).catch(() => null); // admin-entered keys (30s cache)
      const jobs = await claimJobs(prisma, queues, limit);
      worked = jobs.length;
      await Promise.all(
        jobs.map(async (j) => {
          // keep the lock fresh so long renders are not reclaimed after 10 min
          const beat = setInterval(() => prisma.queueJob.update({ where: { id: j.id }, data: { lockedAt: new Date() } }).catch(() => null), 120_000);
          try {
            const res = await HANDLERS[j.queue as QueueName]!({ id: j.id, name: j.name, data: j.data, attempts: j.attempts, maxAttempts: j.max_attempts });
            await completeJob(prisma, j.id, res);
          } catch (err) {
            log.error({ queue: j.queue, id: j.id, err: (err as Error).message }, 'job failed');
            await failJob(prisma, j, err);
          } finally {
            clearInterval(beat);
          }
        }),
      );
    } catch (err) {
      log.error({ err }, 'worker loop error');
    }
    if (!worked) await new Promise((r) => setTimeout(r, 1000));
  }
}

async function main() {
  await prisma.$queryRaw`SELECT 1`;
  log.info('worker connected to postgres (no redis)');
  await scheduleCron();
  const cronTimer = setInterval(() => scheduleCron().catch((err) => log.error({ err }, 'cron')), 60_000);
  await enqueue('health', 'boot', { pid: process.pid });
  log.info('worker ready');
  const shutdown = async () => {
    stopping = true;
    clearInterval(cronTimer);
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await Promise.all([loop(FAST, 5, true), loop(SLOW, Math.max(1, Number(process.env.RENDER_CONCURRENCY) || 1), false)]);
}

main().catch((err) => {
  log.fatal({ err }, 'worker failed to start');
  process.exit(1);
});
