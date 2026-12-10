import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { AuthError } from 'next-auth';
import { signIn } from '@/auth';

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ error?: string; next?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const t = await getTranslations('login');

  async function login(fd: FormData) {
    'use server';
    try {
      await signIn('credentials', { email: String(fd.get('email') ?? ''), password: String(fd.get('password') ?? ''), redirectTo: sp.next ?? `/${locale}` });
    } catch (e) {
      if (e instanceof AuthError) redirect(`/${locale}/login?error=1`);
      throw e;
    }
  }

  return (
    <section className="mx-auto max-w-sm card">
      <h1 className="mb-4 text-xl font-semibold">{t('title')}</h1>
      {sp.error && <p role="alert" className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700">{t('error')}</p>}
      <form action={login} className="space-y-3">
        <div><label className="label" htmlFor="email">{t('email')}</label><input className="input" id="email" name="email" type="email" autoComplete="email" required /></div>
        <div><label className="label" htmlFor="password">{t('password')}</label><input className="input" id="password" name="password" type="password" autoComplete="current-password" required /></div>
        <button className="btn w-full">{t('submit')}</button>
      </form>
      <p className="mt-4 text-xs text-slate-500">{t('demo')}</p>
    </section>
  );
}
