import { prisma, enqueueJob } from '@ams/db';

/** Enqueue long work for the worker in Postgres (rule 5: never run AI/render/publish in a request). */
export async function enqueue(queueName: 'ai' | 'render' | 'publish' | 'pdf' | 'notify' | 'inbox', name: string, data: object) {
  return enqueueJob(prisma, queueName, name, data);
}
