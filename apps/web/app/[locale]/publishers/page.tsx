import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { formatBDT, toMinor } from '@ams/domain';
import { requireActor } from '@/lib/session';

export default async function Publishers({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations('publishers');
  const books = await prisma.book.findMany({ where: { orgId: actor.orgId, deletedAt: null }, include: { skus: true }, orderBy: { titleEn: 'asc' } });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left"><th>{t('book')}</th><th>status</th><th>{t('skus')}</th></tr></thead>
          <tbody>
            {books.map((b) => (
              <tr key={b.id} className="border-t align-top">
                <td><b lang="bn">{b.titleBn}</b><br /><span className="text-slate-500">{b.titleEn}</span></td>
                <td><span className="badge">{b.status}</span></td>
                <td>
                  {b.skus.map((s) => (
                    <div key={s.id}>{s.format}: {formatBDT(toMinor(s.priceMrp.toFixed(2)), locale as 'bn' | 'en')} · {t('stock')} {s.stockQty - s.reservedQty}{s.stockQty <= s.reorderLevel && s.format !== 'ebook' ? ' ⚠' : ''}</div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
