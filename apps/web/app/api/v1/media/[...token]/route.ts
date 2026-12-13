import { Readable } from 'node:stream';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { verifyMediaToken, resolveKey } from '@ams/channels';

export const runtime = 'nodejs';

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.pdf': 'application/pdf',
};

/**
 * Public, signed, expiring media URL. Instagram, Facebook and TikTok fetch media from
 * here when publishing (they cannot log in). Token = HMAC(key, expiry); default 6h.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string[] }> }) {
  const { token } = await params;
  const key = verifyMediaToken(token[0] ?? '');
  if (!key) return new Response('expired or invalid link', { status: 403 });
  let full: string;
  try {
    full = resolveKey(key);
  } catch {
    return new Response('bad key', { status: 400 });
  }
  let size: number;
  try {
    size = (await stat(full)).size;
  } catch {
    return new Response('not found', { status: 404 });
  }
  const type = MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream';
  const range = req.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m) {
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream, {
      status: 206,
      headers: { 'content-type': type, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' },
    });
  }
  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, {
    headers: { 'content-type': type, 'content-length': String(size), 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' },
  });
}
