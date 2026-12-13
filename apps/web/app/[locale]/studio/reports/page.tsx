import { prisma } from '@ams/db';
import { previousMonth } from '@ams/domain';
import { requireActor } from '@/lib/session';
import { isInboxUser, listReports } from '@/lib/inbox';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { requestReportAction } from './actions';

export const dynamic = 'force-dynamic';

/** Studio > Reports: monthly client reports, drafted automatically on the 1st, reviewed by the AM, then published. */
export default async function Reports({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  if (!isInboxUser(actor)) return <p className="card">{T('No access.', 'অনুমতি নেই।')}</p>;
  const [reports, clients] = await Promise.all([listReports(actor), prisma.client.findMany({ where: { orgId: actor.orgId }, orderBy: { nameEn: 'asc' } })]);
  const cname = (id: string) => {
    const c = clients.find((x) => x.id === id);
    return c ? (bn ? c.nameBn || c.nameEn : c.nameEn) : '-';
  };
  const canEdit = actor.roles.some((r) => r === 'admin' || r === 'account_manager');
  const st = (s: string) => (s === 'published' ? T('published', 'প্রকাশিত') : T('draft', 'খসড়া'));
  const rows: GridRow[] = reports.map((r) => {
    const d = r.data as { totals?: { posts?: number; views?: number; engagement?: number } };
    return {
      id: r.id,
      href: `/${locale}/studio/reports/${r.id}`,
      values: { month: r.month, client: cname(r.clientId), status: st(r.status), posts: d.totals?.posts ?? 0, views: d.totals?.views ?? 0, engagement: d.totals?.engagement ?? 0, summary: r.summaryBn || r.summaryEn ? '✓' : '' },
      cells: {
        status: <span className={`badge ${r.status === 'published' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{st(r.status)}</span>,
        summary: <span className="text-xs text-slate-500">{r.summaryBn || r.summaryEn ? '✓' : T('waiting for AI / AM', 'AI / AM এর অপেক্ষায়')}</span>,
      },
    };
  });
  return (
    <DataGrid
      title={T('Monthly client reports', 'ক্লায়েন্টের মাসিক রিপোর্ট')}
      bn={bn}
      exportName="client-reports"
      toolbar={sp.ok === 'queued' ? <span role="status" className="badge bg-green-100 text-green-800">{T('Building, refresh in a few seconds.', 'তৈরি হচ্ছে, কয়েক সেকেন্ড পর রিফ্রেশ করুন।')}</span> : sp.error ? <span role="alert" className="badge bg-red-100 text-red-800">{sp.error}</span> : null}
      addLabel={T('Build report', 'রিপোর্ট তৈরি')}
      addForm={
        canEdit ? (
          <form action={requestReportAction.bind(null, locale)} className="flex flex-wrap items-end gap-2 text-sm">
            <label><span className="label text-xs">{T('Client', 'ক্লায়েন্ট')}</span><select name="clientId" required className="input">{clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}</select></label>
            <label><span className="label text-xs">{T('Month', 'মাস')}</span><input type="month" name="month" defaultValue={previousMonth()} className="input" /></label>
            <button className="btn">{T('Build report now', 'এখনই রিপোর্ট তৈরি')}</button>
            <p className="w-full text-xs text-slate-500">{T('Drafts are also built automatically in the first days of each month. The AM checks the summary and publishes it to the client portal.', 'প্রতি মাসের শুরুতে খসড়া আপনাআপনি তৈরি হয়। AM সারসংক্ষেপ দেখে ক্লায়েন্ট পোর্টালে প্রকাশ করেন।')}</p>
          </form>
        ) : undefined
      }
      columns={[
        { key: 'month', label: T('Month', 'মাস'), filter: true },
        { key: 'client', label: T('Client', 'ক্লায়েন্ট'), filter: true },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
        { key: 'posts', label: T('Posts', 'পোস্ট'), align: 'right', hideSm: true },
        { key: 'views', label: T('Views', 'ভিউ'), align: 'right', hideSm: true },
        { key: 'engagement', label: T('Engagement', 'এনগেজমেন্ট'), align: 'right', hideSm: true },
        { key: 'summary', label: T('Summary', 'সারসংক্ষেপ') },
      ]}
      rows={rows}
      defaultSort={{ key: 'month', dir: 'desc' }}
      empty={T('No reports yet.', 'এখনো রিপোর্ট নেই।')}
    />
  );
}
