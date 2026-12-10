import { api, json } from '@/lib/api';
import { buildQuote } from '@/lib/services';

export const POST = api<{ id: string }>(async (actor, _req, { id }) => json(await buildQuote(actor, id)), 201);
