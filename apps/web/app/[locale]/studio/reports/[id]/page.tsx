import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReportData } from '@ams/domain';
import { requireActor } from '@/lib/session';
import { isInboxUser, loadReport } from '@/lib/inbox';
import { ReportView } from '@/components/ReportView';
import { AutoRefresh } from '@/components/AutoRefresh';
import { rebuildReportAction, saveReportAction, unpublishReportAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function ReportEdit({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale, id } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  if (!isInboxUser(actor)) notFound();
  const r = await loadReport(actor, id);
  if (!r) notFound();
  const { report, client, run } = r;
  const published = report.status === 'published';
  const canEdit = actor.roles.some((x) => x === 'admin' || x === 'account_manager');
  const aiBusy = run && (run.status === 'queued' || run.status === 'running');
  const cn = client ? (bn ? client.nameBn : client.nameEn) : '';
  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap items-center gap-2 text-sm">
        <Link className="text-teal-700 underline" href={`/${locale}/studio/reports`}>← {T('Reports', 'রিপোর্ট')}</Link>
        <span className={`badge ${published ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{published ? T('published', 'প্রকাশিত') : T('draft', 'খসড়া')}</span>
        {aiBusy && <><span className="badge bg-purple-100 text-purple-800">AI {T('writing summary…', 'সারসংক্ষেপ লিখছে…')}</span><AutoRefresh seconds={4} label="" /></>}
        {run?.status === 'failed' && <span className="badge bg-red-100 text-red-800">AI: {run.error}</span>}
      </nav>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{sp.error}</p>}
      {sp.ok && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{sp.ok === 'published' ? T('Published to the client portal. The client was notified.', 'ক্লায়েন্ট পোর্টালে প্রকাশিত, ক্লায়েন্টকে জানানো হয়েছে।') : sp.ok === 'queued' ? T('Rebuilding…', 'আবার তৈরি হচ্ছে…') : T('Saved.', 'সেভ হয়েছে।')}</p>}

      {canEdit && !published && (
        <form action={saveReportAction.bind(null, locale, id)} className="card space-y-2">
          <h2 className="font-semibold">{T('Summary for the client (check the AI draft, numbers come from the data below)', 'ক্লায়েন্টের জন্য সারসংক্ষেপ (AI খসড়া যাচাই করুন, সংখ্যা নিচের ডেটা থেকে)')}</h2>
          <label className="block"><span className="label">বাংলা</span><textarea name="summaryBn" rows={6} defaultValue={report.summaryBn} className="input w-full" lang="bn" /></label>
          <label className="block"><span className="label">English</span><textarea name="summaryEn" rows={6} defaultValue={report.summaryEn} className="input w-full" lang="en" /></label>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost" name="publish" value="0">{T('Save draft', 'খসড়া সেভ')}</button>
            <button className="btn" name="publish" value="1">{T('Save and publish to client', 'সেভ করে ক্লায়েন্টকে প্রকাশ')}</button>
            <button className="btn-ghost ml-auto" formAction={rebuildReportAction.bind(null, locale, id)}>↻ {T('Rebuild numbers + AI draft', 'সংখ্যা + AI খসড়া আবার তৈরি')}</button>
          </div>
        </form>
      )}
      {canEdit && published && (
        <form action={unpublishReportAction.bind(null, locale, id)} className="flex gap-2">
          <button className="btn-ghost text-sm">{T('Unpublish to edit', 'এডিট করতে প্রকাশ বাতিল')}</button>
        </form>
      )}
      <ReportView data={report.data as unknown as ReportData} summary={bn ? report.summaryBn || report.summaryEn : report.summaryEn || report.summaryBn} clientName={cn} bn={bn} />
    </div>
  );
}
