import '../globals.css';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { auth, signOut } from '@/auth';
import { navAreas } from '@/lib/areas';
import { locales, type Locale } from '@/i18n/config';
import { unreadCount } from '@/lib/notify';

export const dynamic = 'force-dynamic';

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!locales.includes(locale as Locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();
  const t = await getTranslations('nav');
  const ta = await getTranslations('app');
  const session = await auth();
  const areas = session?.user ? navAreas({ id: session.user.id, orgId: session.user.orgId, roles: session.user.roles }) : [];
  const other = locale === 'bn' ? 'en' : 'bn';
  const unread = session?.user ? await unreadCount(session.user.orgId, session.user.id) : 0;

  return (
    <html lang={locale}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
        <header className="border-b border-slate-200 bg-white print:hidden">
          <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3" aria-label="Main">
            <Link href={`/${locale}`} className="mr-4 font-semibold text-teal-800">{ta('name')}</Link>
            {areas.map((a) => (
              <Link key={a} href={`/${locale}/${a}`} className="text-sm hover:underline">{t(a)}</Link>
            ))}
            <span className="ml-auto" />
            <Link href={`/${other}`} className="text-sm" lang={other}>{t('switchLang')}</Link>
            {session?.user && (() => {
              const n = unread;
              return (
                <Link href={`/${locale}/notifications`} className="relative text-sm" aria-label={`${t('notifications')}${n ? ` (${n})` : ''}`}>
                  <span aria-hidden="true">🔔</span>
                  {n > 0 && <span className="absolute -right-2 -top-2 rounded-full bg-red-600 px-1.5 text-xs text-white">{n > 99 ? '99+' : n}</span>}
                </Link>
              );
            })()}
            {session?.user ? (
              <form action={async () => { 'use server'; await signOut({ redirectTo: `/${locale}/login` }); }}>
                <span className="mr-2 text-sm text-slate-500">{session.user.name}</span>
                <button className="btn-ghost">{t('logout')}</button>
              </form>
            ) : (
              <Link href={`/${locale}/login`} className="btn">{t('login')}</Link>
            )}
          </nav>
        </header>
        <NextIntlClientProvider messages={messages}>
          <main id="main" className="mx-auto max-w-6xl px-4 py-6">{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
