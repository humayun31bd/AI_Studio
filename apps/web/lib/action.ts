import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { isRedirectError } from 'next/dist/client/components/redirect-error';

/**
 * Run a server-action body; on a thrown error go back to the page the form was on with ?err=message
 * (shown by <ActionError/>) instead of the generic error screen. Redirects inside fn pass through.
 */
export async function orBack(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    if (isRedirectError(e)) throw e;
    const z = e as { issues?: { message: string }[] };
    const msg = (z.issues ? z.issues.map((i) => i.message).join(' | ') : (e as Error).message || 'Something went wrong').slice(0, 300);
    const ref = (await headers()).get('referer');
    const u = new URL(ref ?? '/', 'http://x');
    u.searchParams.set('err', msg);
    redirect(u.pathname + u.search);
  }
}
