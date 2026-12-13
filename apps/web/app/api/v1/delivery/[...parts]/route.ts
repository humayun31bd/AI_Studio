import { Readable } from 'node:stream';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolveKey } from '@ams/channels';
import { openDelivery, countDownload } from '@/lib/review';
import { zipStream, ZIP_MAX_BYTES } from '@/lib/zip';

export const runtime = 'nodejs';

const disp = (name: string) => `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;

/** /api/v1/delivery/<token>/zip or /api/v1/delivery/<token>/file/<versionId>. Public, token-gated. */
export async function GET(_req: Request, { params }: { params: Promise<{ parts: string[] }> }) {
  const { parts } = await params;
  const [token, what, id] = parts;
  const d = await openDelivery(token ?? '');
  if (!d) return new Response('link expired or not valid', { status: 410 });
  const headers = { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };

  if (what === 'zip') {
    const total = d.files.reduce((a, f) => a + f.size, 0);
    if (total > ZIP_MAX_BYTES) return new Response('pack too large for one zip, download files one by one', { status: 413 });
    await countDownload(d.pack.id);
    const body = zipStream(d.files.map((f) => ({ name: f.name, path: resolveKey(f.key) })));
    return new Response(body, { headers: { ...headers, 'content-type': 'application/zip', 'content-disposition': disp(`${d.pack.name}.zip`) } });
  }
  if (what === 'file' && id) {
    const f = d.files.find((x) => x.id === id);
    if (!f) return new Response('not found', { status: 404 });
    const full = resolveKey(f.key);
    const s = await stat(full).catch(() => null);
    if (!s) return new Response('not found', { status: 404 });
    await countDownload(d.pack.id);
    return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, {
      headers: { ...headers, 'content-type': 'application/octet-stream', 'content-length': String(s.size), 'content-disposition': disp(f.name) },
    });
  }
  return new Response('not found', { status: 404 });
}
