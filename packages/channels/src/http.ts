import { PermanentError } from './types';

/** fetch JSON; 4xx (except 408/429) = PermanentError, others retryable. */
export async function http<T = any>(url: string, init: RequestInit & { json?: unknown; form?: Record<string, string | undefined> } = {}): Promise<{ data: T; res: Response }> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json; charset=utf-8');
    body = JSON.stringify(init.json);
  } else if (init.form) {
    const f = new URLSearchParams();
    for (const [k, v] of Object.entries(init.form)) if (v !== undefined) f.set(k, v);
    body = f;
  }
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers, body, signal: init.signal ?? AbortSignal.timeout(120_000) });
  } catch (e) {
    throw new Error(`network error: ${(e as Error).message}`);
  }
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* not json */
  }
  if (!res.ok) {
    const msg = data?.error?.message ?? data?.error?.error_user_msg ?? data?.error_description ?? data?.error?.code ?? (typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300));
    const m = `${res.status} ${msg}`;
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) throw new PermanentError(m, res.status === 401 ? 'auth' : 'client');
    throw new Error(m);
  }
  return { data: data as T, res };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
