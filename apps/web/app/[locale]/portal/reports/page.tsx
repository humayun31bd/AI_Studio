import Link from 'next/link';
import { requireActor } from '@/lib/session';
import { listReports } from '@/lib/inbox';

export const dynamic = 'force-dynamic';

export default async function PortalReports({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const reports = actor.clientId ? await listReports(actor) : [];
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-semibold">{bn ? 'মাসিক রিপোর্ট' : 'Monthly reports'}</h1>
      <ul className="grid gap-2 md:grid-cols-3">
        {reports.map((r) => (
          <li key={r.id}><Link className="card block hover:ring-2 hover:ring-teal-600" href={`/${locale}/portal/reports/${r.id}`}><b>{r.month}</b></Link></li>
        ))}
        {!reports.length && <li className="card text-slate-500">{bn ? 'এখনো কোনো রিপোর্ট নেই।' : 'No reports yet.'}</li>}
      </ul>
    </div>
  );
}
