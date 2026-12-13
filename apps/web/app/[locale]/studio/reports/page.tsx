import Link from 'next/link';
import { prisma } from '@ams/db';
import { previousMonth } from '@ams/domain';
import { requireActor } from '@/lib/session';
import { isInboxUser, listReports } from '@/lib/inbox';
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
  const [reports, clients] = await Promise.all([listReports(actor, sp.client), prisma.client.findMany({ where: { orgId: actor.orgId }, orderBy: { nameEn: 'asc' } })]);
  const cname = (id: string) => {
    const c = clients.find((x) => x.id === id);
    return c ? (bn ? c.nameBn : c.nameEn) : '-';
  };
  const canEdit = actor.roles.some((r) => r === 'admin' || r === 'account_manager');
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{T('Monthly client reports', 'ক্লায়েন্টের মাসিক রিপোর্ট')}</h1>
      <p className="text-sm text-slate-600">{T('Drafts are built automatically in the first days of each month from published posts, the inbox and jobs. The account manager checks the summary and publishes it to the client portal.', 'প্রতি মাসের শুরুতে প্রকাশিত পোস্ট, ইনবক্স ও কাজ থেকে খসড়া আপনাআপনি তৈরি হয়। অ্যাকাউন্ট ম্যানেজার সারসংক্ষেপ দেখে ক্লায়েন্ট পোর্টালে প্রকাশ করেন।')}</p>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{sp.error}</p>}
      {sp.ok === 'queued' && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{T('Building, refresh in a few seconds.', 'তৈরি হচ্ছে, কয়েক সেকেন্ড পর রিফ্রেশ করুন।')}</p>}
      {canEdit && (
        <form action={requestReportAction.bind(null, locale)} className="card flex flex-wrap items-end gap-2 text-sm">
          <label><span className="label text-xs">{T('Client', 'ক্লায়েন্ট')}</span><select name="clientId" required className="input">{clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}</select></label>
          <label><span className="label text-xs">{T('Month', 'মাস')}</span><input type="month" name="month" defaultValue={previousMonth()} className="input" /></label>
          <button className="btn">{T('Build report now', 'এখনই রিপোর্ট তৈরি')}</button>
        </form>
      )}
      <table className="w-full text-sm">
        <thead><tr className="text-left text-slate-500"><th>{T('Month', 'মাস')}</th><th>{T('Client', 'ক্লায়েন্ট')}</th><th>{T('Status', 'অবস্থা')}</th><th>{T('Summary', 'সারসংক্ষেপ')}</th></tr></thead>
        <tbody>
          {reports.map((r) => (
            <tr key={r.id} className="border-t">
              <td><Link className="text-teal-700 underline" href={`/${locale}/studio/reports/${r.id}`}>{r.month}</Link></td>
              <td>{cname(r.clientId)}</td>
              <td><span className={`badge ${r.status === 'published' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{r.status === 'published' ? T('published', 'প্রকাশিত') : T('draft', 'খসড়া')}</span></td>
              <td className="text-xs text-slate-500">{(r.summaryBn || r.summaryEn) ? '✓' : T('waiting for AI / AM', 'AI / AM এর অপেক্ষায়')}</td>
            </tr>
          ))}
          {!reports.length && <tr><td colSpan={4} className="py-3 text-slate-500">{T('No reports yet.', 'এখনো রিপোর্ট নেই।')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
