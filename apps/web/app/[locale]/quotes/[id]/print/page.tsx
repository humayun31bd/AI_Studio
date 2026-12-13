import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { prisma } from '@ams/db';
import { formatBDT, toMinor } from '@ams/domain';
import { requireActor } from '@/lib/session';
import { PrintButton } from '@/components/PrintButton';

export const dynamic = 'force-dynamic';

/** Print-ready quotation. Browser "Save as PDF" produces the PDF (decision D-quote-pdf). */
export default async function QuotePrint({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations();
  const quote = await prisma.quote.findFirst({
    where: { id, orgId: actor.orgId, ...(actor.clientId ? { brief: { clientId: actor.clientId } } : {}) },
    include: { lines: true, brief: true },
  });
  if (!quote) notFound();
  const [client, org, job] = await Promise.all([
    prisma.client.findFirst({ where: { id: quote.brief.clientId, orgId: actor.orgId } }),
    prisma.org.findFirst({ where: { id: actor.orgId } }),
    prisma.job.findFirst({ where: { briefId: quote.briefId, orgId: actor.orgId } }),
  ]);
  const L = locale === 'bn' ? 'bn-BD' : 'en-GB';
  const money = (d: { toFixed(n: number): string }) => formatBDT(toMinor(d.toFixed(2)), locale as 'bn' | 'en');
  return (
    <article className="mx-auto max-w-3xl bg-white p-6 text-sm print:p-0">
      <div className="mb-4 flex justify-end"><PrintButton label={t('board.printQuote')} /></div>
      <header className="mb-6 flex items-start justify-between border-b pb-4">
        <div>
          <p className="text-xl font-semibold">{org?.name ?? 'ARGG'}</p>
          <p className="text-slate-500">AI Media Studio</p>
        </div>
        <div className="text-right">
          <h1 className="text-2xl font-semibold">{t('quote.title')}</h1>
          <p>{job?.code ?? ''} · v{quote.version}</p>
          <p>{quote.createdAt.toLocaleDateString(L)}</p>
          {quote.validUntil && <p>{t('quote.validUntil')}: {quote.validUntil.toLocaleDateString(L)}</p>}
        </div>
      </header>
      <section className="mb-4">
        <p className="font-semibold">{client ? (locale === 'bn' ? client.nameBn : client.nameEn) : ''}</p>
        <p>{quote.brief.title}</p>
      </section>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b text-left"><th className="py-1">#</th><th>{t('common.qty')}</th><th>{t('common.unitPrice')}</th><th>{t('common.vat')}</th><th className="text-right">{t('common.total')}</th></tr>
        </thead>
        <tbody>
          {quote.lines.map((l) => (
            <tr key={l.id} className="border-b"><td className="py-1">{l.description}</td><td>{l.qty.toString()}</td><td>{money(l.unitPrice)}</td><td>{l.vatPct.toString()}%</td><td className="text-right">{money(l.total)}</td></tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={4} className="pt-2">{t('common.subtotal')}</td><td className="pt-2 text-right">{money(quote.subtotal)}</td></tr>
          <tr><td colSpan={4}>{t('common.vat')}</td><td className="text-right">{money(quote.vat)}</td></tr>
          <tr className="text-base font-semibold"><td colSpan={4}>{t('common.total')}</td><td className="text-right">{money(quote.total)}</td></tr>
        </tfoot>
      </table>
      {quote.acceptedAt && (
        <p className="mt-6 border-t pt-2">{t('quote.accepted')}: {quote.acceptedBy} · {quote.acceptedAt.toISOString()} · IP {quote.acceptedIp}</p>
      )}
    </article>
  );
}
