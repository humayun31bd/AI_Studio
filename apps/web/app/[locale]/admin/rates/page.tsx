import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { requireAdmin } from '../guard';
import { saveRate } from '../actions';

export default async function RatesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireAdmin(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const rates = await prisma.rateCard.findMany({ where: { orgId: a.orgId }, orderBy: [{ kind: 'asc' }, { format: 'asc' }] });
  const rows: GridRow[] = rates.map((r) => ({
    id: r.id,
    values: { name: bn ? r.nameBn : r.nameEn, kind: r.kind, format: r.format ?? '-', price: Number(r.unitPrice), vat: Number(r.vatPct) },
    cells: {
      name: <span className="font-medium">{bn ? r.nameBn : r.nameEn}</span>,
      price: (
        <form action={saveRate} className="flex justify-end gap-2">
          <input type="hidden" name="id" value={r.id} />
          <input className="input w-32 py-1 text-right" name="unitPrice" type="number" step="0.01" min="0" defaultValue={r.unitPrice.toString()} aria-label={T('Unit price', 'মূল্য')} />
          <input className="input w-20 py-1 text-right" name="vatPct" type="number" step="0.01" min="0" max="100" defaultValue={r.vatPct.toString()} aria-label="VAT %" />
          <button className="btn-ghost py-1">{T('Save', 'সেভ')}</button>
        </form>
      ),
    },
  }));
  return (
    <DataGrid
      title={T('Rate card', 'রেট কার্ড')}
      bn={bn}
      exportName="rate-card"
      columns={[
        { key: 'name', label: T('Item', 'আইটেম') },
        { key: 'kind', label: T('Kind', 'ধরন'), filter: true },
        { key: 'format', label: T('Format', 'ফরম্যাট'), filter: true },
        { key: 'price', label: T('Unit price ৳ / VAT %', 'মূল্য ৳ / ভ্যাট %'), align: 'right' },
      ]}
      rows={rows}
    />
  );
}
