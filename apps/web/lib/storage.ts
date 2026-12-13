import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';

/**
 * Files live on the host server disk (owner decision 2026-12-13), not S3.
 * Layout: <UPLOAD_DIR>/<orgId>/<yyyy-mm>/<uuid>-<safe name>. Served only through
 * /api/v1/files/<key>, which checks the session org.
 */
export function uploadRoot() {
  const dir = process.env.UPLOAD_DIR || './uploads';
  // Relative paths resolve from the repo root (web runs in apps/web).
  return path.isAbsolute(dir) ? dir : path.resolve(process.cwd(), '../..', dir);
}

export const MAX_UPLOAD_BYTES = Number(process.env.UPLOAD_MAX_MB || 200) * 1024 * 1024;

export interface StoredFile {
  kind: 'file';
  key: string;
  name: string;
  size: number;
  type: string;
  sha256: string;
}

const safe = (n: string) => n.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '_').slice(-120) || 'file';

export async function saveUpload(orgId: string, file: File): Promise<StoredFile> {
  if (file.size === 0) throw new Error('empty file');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`file too large (max ${MAX_UPLOAD_BYTES / 1048576} MB)`);
  const month = new Date().toISOString().slice(0, 7);
  const key = `${orgId}/${month}/${randomUUID()}-${safe(file.name)}`;
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  const buf = Buffer.from(await file.arrayBuffer());
  await writeFile(full, buf, { flag: 'wx' });
  return { kind: 'file', key, name: file.name, size: file.size, type: file.type || 'application/octet-stream', sha256: createHash('sha256').update(buf).digest('hex') };
}

/** Resolve a key to an absolute path; refuses traversal outside the upload root. */
export function resolveKey(key: string) {
  const root = uploadRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('bad key');
  return full;
}

export async function openUpload(key: string) {
  const full = resolveKey(key);
  const s = await stat(full);
  return { size: s.size, stream: createReadStream(full) };
}
