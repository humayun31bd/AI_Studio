import { requireActor } from '@/lib/session';
import { listReports } from '@/lib/inbox';
import { DataGrid, type GridRow } from '@/components/DataGrid';

export const dynamic = 'force-dynamic';

export default async function PortalReports({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const reports = actor.clientId ? await listReports(actor) : [];
  const rows: GridRow[] = reports.map((r) => {
    const d = r.data as { totals?: { posts?: number; views?: number; engagement?: number } };
    return { id: r.id, href: `/${locale}/portal/reports/${r.id}`, values: { month: r.month, posts: d.totals?.posts ?? 0, views: d.totals?.views ?? 0, engagement: d.totals?.engagement ?? 0, published: r.publishedAt?.toISOString().slice(0, 10) ?? '' } };
  });
  return (
    <DataGrid
      title={bn ? 'মাসিক রিপোর্ট' : 'Monthly reports'}
      bn={bn}
      exportName="reports"
      columns={[
        { key: 'month', label: bn ? 'মাস' : 'Month' },
        { key: 'posts', label: bn ? 'পোস্ট' : 'Posts', align: 'right' },
        { key: 'views', label: bn ? 'ভিউ' : 'Views', align: 'right' },
        { key: 'engagement', label: bn ? 'এনগেজমেন্ট' : 'Engagement', align: 'right', hideSm: true },
        { key: 'published', label: bn ? 'প্রকাশ' : 'Published', hideSm: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'month', dir: 'desc' }}
      empty={bn ? 'এখনো কোনো রিপোর্ট নেই।' : 'No reports yet.'}
    />
  );
}
