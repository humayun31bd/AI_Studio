import Link from 'next/link';
import { requireActor } from '@/lib/session';

const TABS = [
  ['', 'Calendar', 'ক্যালেন্ডার'],
  ['/new', 'New post', 'নতুন পোস্ট'],
  ['/accounts', 'Accounts', 'অ্যাকাউন্ট'],
  ['/analytics', 'Analytics', 'অ্যানালিটিক্স'],
] as const;

export default async function SocialLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireActor(locale);
  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2" aria-label="Social">
        <span className="mr-2 font-semibold">{locale === 'bn' ? 'সোশ্যাল মিডিয়া' : 'Social media'}</span>
        {TABS.map(([p, en, bn]) => (
          <Link key={p} href={`/${locale}/studio/social${p}`} className="btn-ghost text-sm">{locale === 'bn' ? bn : en}</Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
