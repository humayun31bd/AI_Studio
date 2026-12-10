import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { ForbiddenError, TransitionError } from '@ams/domain';
import { getActor, type SessionActor } from './session';

/** Wrap a REST handler: auth, error mapping (400/403/409/422). */
export function api<P>(fn: (actor: SessionActor, req: Request, params: P) => Promise<unknown>, status = 200) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    try {
      const out = await fn(actor, req, await ctx.params);
      return NextResponse.json(out, { status });
    } catch (e) {
      if (e instanceof ZodError) return NextResponse.json({ error: 'validation', issues: e.issues }, { status: 400 });
      if (e instanceof ForbiddenError) return NextResponse.json({ error: 'forbidden', action: e.action }, { status: 403 });
      if (e instanceof TransitionError)
        return NextResponse.json({ error: e.code, message: e.message, reasons: e.reasons }, { status: e.code === 'forbidden' ? 403 : e.code === 'gate_failed' ? 422 : 409 });
      if ((e as { code?: string }).code === 'P2025') return NextResponse.json({ error: 'not_found' }, { status: 404 });
      console.error(e);
      return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
  };
}

export const json = <T,>(v: T) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))) as T;
