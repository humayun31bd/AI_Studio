import { NextResponse } from 'next/server';
import { api } from '@/lib/api';
import { requestClarify } from '@/lib/services';

export const POST = api<{ id: string }>(async (actor, _req, { id }) => ({ runId: await requestClarify(actor, id) }), 202);
void NextResponse;
