import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { AuthError } from 'next-auth';
import { signIn } from '@/auth';
import { BrandMark } from '@/components/Sidebar';

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ error?: string; next?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const t = await getTranslations('login');
  const bn = locale === 'bn';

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
    <div className="mx-auto grid max-w-5xl overflow-hidden md:grid-cols-[1.1fr_1fr]" style={{ border: '1px solid var(--border)', borderRadius: 18, background: 'var(--surface)', boxShadow: 'var(--shadow-lg)' }}>
      <aside className="relative hidden flex-col justify-between p-10 md:flex" style={{ background: 'var(--text)', color: 'var(--bg)' }}>
        <div className="flex items-center gap-3">
          <span style={{ filter: 'invert(1)' }}><BrandMark size={34} /></span>
          <span className="text-sm font-semibold tracking-wide opacity-80">ARGG</span>
        </div>
        <div>
          <p className="mb-4 text-[11px] font-semibold uppercase tracking-[.18em] opacity-60">{bn ? 'ক্রিয়েটিভ স্টুডিও' : 'Creative studio'}</p>
          <p className="text-[34px] leading-[1.15]" style={{ fontFamily: 'var(--font-display)', fontWeight: 500, letterSpacing: '-0.02em' }}>
            {bn ? 'ব্রিফ থেকে পোস্ট, এক জায়গায়।' : <>From brief to post,<br /><em style={{ color: '#9fd7c4' }}>all in one place.</em></>}
          </p>
          <p className="mt-4 max-w-sm text-sm leading-relaxed opacity-70">
            {bn ? 'স্ক্রিপ্ট, ভিডিও, রিভিউ, সোশ্যাল পোস্ট, ইনবক্স আর ক্লায়েন্ট রিপোর্ট। আপনার পুরো টিম একসাথে।' : 'Scripts, video, reviews, social posts, inbox and client reports. Your whole team, working together.'}
          </p>
        </div>
        <p className="text-xs opacity-50">© {new Date().getFullYear()} ARGG · aistudio.arggbd.com</p>
      </aside>

      <section className="p-8 sm:p-10">
        <div className="mb-8 flex items-center gap-2.5 md:hidden"><BrandMark /><span className="font-semibold">AI Media Studio</span></div>
        <h1 className="text-[28px] leading-tight">{t('title')}</h1>
        <p className="mb-7 mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>{bn ? 'আপনার অ্যাকাউন্টে প্রবেশ করুন' : 'Welcome back. Sign in to continue.'}</p>
        {sp.error && <p role="alert" className="mb-4 rounded-lg px-3 py-2 text-sm" style={{ background: 'var(--bad-soft)', color: 'var(--bad)' }}>{t('error')}</p>}
        <form action={login} className="space-y-4">
          <div><label className="label" htmlFor="email">{t('email')}</label><input className="input h-11" id="email" name="email" type="email" autoComplete="email" required autoFocus /></div>
          <div><label className="label" htmlFor="password">{t('password')}</label><input className="input h-11" id="password" name="password" type="password" autoComplete="current-password" required /></div>
          <button className="btn h-11 w-full text-[15px]">{t('submit')}</button>
        </form>
        <p className="mt-6 text-xs leading-relaxed" style={{ color: 'var(--faint)' }}>{t('demo')}</p>
      </section>
    </div>
  );
}
