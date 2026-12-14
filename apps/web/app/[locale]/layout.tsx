import '../globals.css';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { signOut } from '@/auth';
import { locales, type Locale } from '@/i18n/config';
import { unreadCount } from '@/lib/notify';
import { getActor } from '@/lib/session';
import { buildNav } from '@/lib/nav';
import { Sidebar } from '@/components/Sidebar';
import { ThemeToggle, themeBootScript } from '@/components/ThemeToggle';
import { Icon } from '@/components/Icon';
import { ActionError } from '@/components/ActionError';
import { Suspense } from 'react';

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
  const actor = await getActor().catch(() => null);
  const bn = locale === 'bn';
  const other = bn ? 'en' : 'bn';
  const unread = actor ? await unreadCount(actor.orgId, actor.id) : 0;
  const groups = actor ? await buildNav(actor, locale, unread) : [];
  const user = actor ? await import('@ams/db').then(({ prisma }) => prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } })) : null;
  const ROLE: Record<string, [string, string]> = { admin: ['Administrator', 'অ্যাডমিন'], account_manager: ['Account manager', 'অ্যাকাউন্ট ম্যানেজার'], producer: ['Producer', 'প্রোডিউসার'], publisher: ['Publisher', 'পাবলিশার'], finance: ['Finance', 'ফিনান্স'], client: ['Client', 'ক্লায়েন্ট'] };
  const roleKey = actor?.roles[0] ?? '';
  const roleLabel = ROLE[roleKey] ? ROLE[roleKey]![bn ? 1 : 0] : roleKey.replace(/_/g, ' ');

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
        <div className="flex min-h-screen">
          {actor && <Sidebar groups={groups} bn={bn} brand={ta('name')} home={`/${locale}`} user={{ name: user?.name ?? '', role: roleLabel }} />}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 print:hidden" style={{ background: 'color-mix(in oklab, var(--bg) 88%, transparent)', backdropFilter: 'blur(8px)', borderBottom: '1px solid var(--border)' }}>
              <div className={`flex h-14 items-center gap-2 pr-4 ${actor ? 'pl-14 lg:pl-6' : 'pl-4'}`}>
                {!actor && <Link href={`/${locale}`} className="font-semibold no-underline" style={{ color: 'var(--text)' }}>{ta('name')}</Link>}
                <span className="ml-auto" />
                <ThemeToggle bn={bn} />
                <Link href={`/${other}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium no-underline hover:bg-[var(--surface-3)]" style={{ color: 'var(--text-2)' }} lang={other}>
                  <Icon name="globe" size={15} /><span className="hidden min-[360px]:inline">{t('switchLang')}</span>
                </Link>
                {actor && (
                  <Link href={`/${locale}/notifications`} className="relative grid h-8 w-8 place-items-center rounded-lg hover:bg-[var(--surface-3)]" style={{ color: 'var(--text-2)' }} aria-label={`${t('notifications')}${unread ? ` (${unread})` : ''}`}>
                    <Icon name="bell" />
                    {unread > 0 && <span className="count absolute -right-1 -top-1">{unread > 99 ? '99+' : unread}</span>}
                  </Link>
                )}
                {actor ? (
                  <form action={async () => { 'use server'; await signOut({ redirectTo: `/${locale}/login` }); }}>
                    <button className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium hover:bg-[var(--surface-3)]" style={{ color: 'var(--text-2)' }} title={t('logout')}>
                      <Icon name="logout" size={15} /><span className="hidden sm:inline">{t('logout')}</span>
                    </button>
                  </form>
                ) : (
                  <Link href={`/${locale}/login`} className="btn">{t('login')}</Link>
                )}
              </div>
            </header>
            <NextIntlClientProvider messages={messages}>
              <main id="main" className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-7 sm:px-6 lg:px-8"><Suspense fallback={null}><ActionError bn={bn} /></Suspense>{children}</main>
            </NextIntlClientProvider>
          </div>
        </div>
      </body>
    </html>
  );
}
