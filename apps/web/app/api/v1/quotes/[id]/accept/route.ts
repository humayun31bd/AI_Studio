import { z } from 'zod';
import { api, json } from '@/lib/api';
import { acceptQuote } from '@/lib/services';

export const POST = api<{ id: string }>(async (actor, req, { id }) => {
  const body = z.object({ signerName: z.string().min(2), agree: z.literal(true) }).parse(await req.json());
  return json(await acceptQuote(actor, id, body.signerName));
});
