import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { isRedirectError } from 'next/dist/client/components/redirect-error';

type Msg = { en: string; bn: string };

/**
 * Run a server-action body and go back to the page the form was on:
 * - on error with ?err=message (red banner)
 * - on success, if `ok` is given, with ?ok=message (green banner)
 * Both are shown by <ActionError/>. Redirects inside fn pass through.
 */
export async function orBack(fn: () => Promise<unknown>, ok?: Msg) {
  const ref = (await headers()).get('referer');
  const u = new URL(ref ?? '/', 'http://x');
  u.searchParams.delete('err');
  u.searchParams.delete('ok');
  try {
    await fn();
  } catch (e) {
    if (isRedirectError(e)) throw e;
    const z = e as { issues?: { message: string }[] };
    const msg = (z.issues ? z.issues.map((i) => i.message).join(' | ') : (e as Error).message || 'Something went wrong').slice(0, 300);
    u.searchParams.set('err', msg);
    redirect(u.pathname + u.search);
  }
  if (ok && ref) {
    revalidatePath('/', 'layout');
    u.searchParams.set('ok', u.pathname.startsWith('/bn') ? ok.bn : ok.en);
    redirect(u.pathname + u.search);
  }
}
