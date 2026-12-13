import path from 'node:path';

/**
 * Host-disk upload root, shared by web and worker (both run from apps/<name>).
 * Relative UPLOAD_DIR resolves from the repo root.
 */
export function uploadRoot() {
  const dir = process.env.UPLOAD_DIR || './uploads';
  return path.isAbsolute(dir) ? dir : path.resolve(process.cwd(), '../..', dir);
}

/** Resolve a key to an absolute path; refuses traversal outside the upload root. */
export function resolveKey(key: string) {
  const root = uploadRoot();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('bad key');
  return full;
}

/** Public base URL of the app (needed for Instagram/TikTok to pull media). */
export function appUrl() {
  return (process.env.APP_URL || process.env.AUTH_URL || 'http://localhost:3000').replace(/\/$/, '');
}
