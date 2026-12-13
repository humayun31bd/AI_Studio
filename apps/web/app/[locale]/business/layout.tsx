import Link from 'next/link';
import { requireBiz } from './guard';

const TABS = [
  ['', 'Profit & loss', 'লাভ-ক্ষতি'],
  ['/orders', 'Orders', 'অর্ডার'],
  ['/services', 'Services', 'সার্ভিস'],
  ['/expenses', 'Expenses', 'খরচ'],
] as const;

export default async function BizLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireBiz(locale);
  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-2" aria-label="Business">
        {TABS.map(([p, en, bn]) => (
          <Link key={p} href={`/${locale}/business${p}`} className="btn-ghost text-sm">{locale === 'bn' ? bn : en}</Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
