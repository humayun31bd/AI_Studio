import { z } from 'zod';
import { JOB_EVENTS } from '@ams/domain';
import { api, json } from '@/lib/api';
import { jobTransition } from '@/lib/services';

/** POST /api/v1/jobs/:id/transition { event } — the only way to change job status. */
export const POST = api<{ id: string }>(async (actor, req, { id }) => {
  const { event } = z.object({ event: z.enum(JOB_EVENTS) }).parse(await req.json());
  return json(await jobTransition(actor, id, event));
});
