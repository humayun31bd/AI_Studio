import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReportData } from '@ams/domain';
import { requireActor } from '@/lib/session';
import { loadReport } from '@/lib/inbox';
import { ReportView } from '@/components/ReportView';
import { PrintButton } from '@/components/PrintButton';

export const dynamic = 'force-dynamic';

export default async function PortalReport({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  if (!actor.clientId) notFound();
  const r = await loadReport(actor, id);
  if (!r) notFound();
  return (
    <div className="space-y-3">
      <nav className="flex items-center gap-2 text-sm print:hidden">
        <Link className="text-teal-700 underline" href={`/${locale}/portal/reports`}>← {bn ? 'রিপোর্ট' : 'Reports'}</Link>
        <PrintButton label={bn ? 'প্রিন্ট / PDF সেভ' : 'Print / save PDF'} />
      </nav>
      <ReportView data={r.report.data as unknown as ReportData} summary={bn ? r.report.summaryBn || r.report.summaryEn : r.report.summaryEn || r.report.summaryBn} clientName={r.client ? (bn ? r.client.nameBn : r.client.nameEn) : ''} bn={bn} />
    </div>
  );
}
