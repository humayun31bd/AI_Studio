import { prisma } from '@ams/db';
import { requireAdmin } from '../guard';
import { saveRate } from '../actions';

export default async function RatesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireAdmin(locale);
  const bn = locale === 'bn';
  const rates = await prisma.rateCard.findMany({ where: { orgId: a.orgId }, orderBy: [{ kind: 'asc' }, { format: 'asc' }] });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{bn ? 'রেট কার্ড' : 'Rate card'}</h1>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-slate-500"><th className="p-2">{bn ? 'আইটেম' : 'Item'}</th><th className="p-2">{bn ? 'ধরন' : 'Kind / format'}</th><th className="p-2">{bn ? 'মূল্য (৳) ও ভ্যাট %' : 'Unit price (BDT) and VAT %'}</th></tr></thead>
        <tbody>
          {rates.map((r) => (
            <tr key={r.id} className="border-t border-slate-200">
              <td className="p-2 font-medium">{bn ? r.nameBn : r.nameEn}</td>
              <td className="p-2 text-slate-500">{r.kind} / {r.format ?? '-'}</td>
              <td className="p-2">
                <form action={saveRate} className="flex gap-2">
                  <input type="hidden" name="id" value={r.id} />
                  <input className="input w-32 py-1" name="unitPrice" type="number" step="0.01" min="0" defaultValue={r.unitPrice.toString()} />
                  <input className="input w-20 py-1" name="vatPct" type="number" step="0.01" min="0" max="100" defaultValue={r.vatPct.toString()} />
                  <button className="btn-ghost">{bn ? 'সেভ' : 'Save'}</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
