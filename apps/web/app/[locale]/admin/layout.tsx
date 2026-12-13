import Link from 'next/link';
import { requireAdmin } from './guard';

const TABS = [
  ['', 'Overview', 'সারসংক্ষেপ'],
  ['/users', 'Users', 'ব্যবহারকারী'],
  ['/clients', 'Clients', 'ক্লায়েন্ট'],
  ['/rates', 'Rate card', 'রেট কার্ড'],
  ['/audit', 'Audit log', 'অডিট লগ'],
  ['/server', 'Settings: Server status', 'সেটিংস: সার্ভার স্ট্যাটাস'],
  ['/integrations', 'Settings: Social & AI keys', 'সেটিংস: সোশ্যাল ও AI কী'],
  ['/prompts', 'AI prompts', 'AI প্রম্পট'],
] as const;

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin(locale);
  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-2" aria-label="Admin">
        {TABS.map(([p, en, bn]) => (
          <Link key={p} href={`/${locale}/admin${p}`} className="btn-ghost text-sm">{locale === 'bn' ? bn : en}</Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
