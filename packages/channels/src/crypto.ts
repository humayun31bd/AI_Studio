import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * AES-256-GCM for OAuth tokens at rest. Key: TOKEN_ENC_KEY (32 bytes, base64 or hex).
 * Format: v1:<iv b64>:<tag b64>:<ciphertext b64>.
 */
function key(): Buffer {
  const raw = process.env.TOKEN_ENC_KEY;
  if (raw) {
    const b = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (b.length !== 32) throw new Error('TOKEN_ENC_KEY must be 32 bytes (64 hex chars or base64)');
    return b;
  }
  if (process.env.NODE_ENV === 'production') throw new Error('TOKEN_ENC_KEY is required in production');
  // Dev fallback only: derived from AUTH_SECRET so local runs work.
  return createHash('sha256').update(`ams-token:${process.env.AUTH_SECRET ?? 'dev'}`).digest();
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function decryptJson<T = unknown>(blob: string): T {
  const [v, iv, tag, data] = blob.split(':');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('bad token blob');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8')) as T;
}

/** Signed, expiring token for public media URLs (Instagram/TikTok pull media by URL). */
function mediaSecret() {
  return createHash('sha256').update(`ams-media:${process.env.AUTH_SECRET ?? 'dev'}`).digest();
}

export function signMediaKey(key: string, ttlS = 6 * 3600, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + ttlS;
  const payload = Buffer.from(JSON.stringify({ k: key, e: exp })).toString('base64url');
  const sig = createHmac('sha256', mediaSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyMediaToken(token: string, now = Date.now()): string | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const want = createHmac('sha256', mediaSecret()).update(payload).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const { k, e } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { k: string; e: number };
    return e * 1000 >= now ? k : null;
  } catch {
    return null;
  }
}

/** OAuth state: HMAC-signed, 15 min, binds org+user+provider. */
export function signState(data: Record<string, string>, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ ...data, e: Math.floor(now / 1000) + 900 })).toString('base64url');
  return `${payload}.${createHmac('sha256', mediaSecret()).update('state:' + payload).digest('base64url')}`;
}

export function verifyState(state: string, now = Date.now()): Record<string, string> | null {
  const [payload, sig] = state.split('.');
  if (!payload || !sig) return null;
  const want = createHmac('sha256', mediaSecret()).update('state:' + payload).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const d = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, string> & { e: number };
  return d.e * 1000 >= now ? d : null;
}
