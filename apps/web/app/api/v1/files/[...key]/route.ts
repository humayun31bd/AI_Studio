import { Readable } from 'node:stream';
import { getActor } from '@/lib/session';
import { openUpload } from '@/lib/storage';

export const runtime = 'nodejs';

/** Authenticated download of a stored upload. Staff only, own org only. */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const actor = await getActor();
  if (!actor) return new Response('unauthorized', { status: 401 });
  const { key } = await params;
  const k = key.map(decodeURIComponent).join('/');
  if (k.split('/')[0] !== actor.orgId || actor.clientId) return new Response('forbidden', { status: 403 });
  try {
    const f = await openUpload(k);
    const name = k.split('/').pop()!.replace(/^[0-9a-f-]{36}-/, '');
    return new Response(Readable.toWeb(f.stream) as ReadableStream, {
      headers: {
        'content-length': String(f.size),
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    });
  } catch {
    return new Response('not found', { status: 404 });
  }
}
