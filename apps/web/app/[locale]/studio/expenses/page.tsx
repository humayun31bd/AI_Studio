import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { EXPENSE_CATEGORIES, PAY_METHODS, catName, tk, ymd } from '../../business/guard';
import { claimExpense } from '../../business/actions';

/** Employee self-service: submit expense claims and see their status. */
export default async function MyExpenses({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireActor(locale);
  const bn = locale === 'bn';
  const rows = await prisma.expense.findMany({ where: { orgId: a.orgId, employeeId: a.id }, orderBy: { date: 'desc' }, take: 100 });
  const claimable = EXPENSE_CATEGORIES.filter(([k]) => !['salary', 'bonus', 'commission', 'rent'].includes(k));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{bn ? 'আমার খরচ / বিল' : 'My expenses & claims'}</h1>
      <form action={claimExpense} className="card grid gap-2 md:grid-cols-4">
        <input className="input" type="date" name="date" defaultValue={ymd(new Date())} />
        <select className="input" name="category">{claimable.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
        <input className="input" name="amount" type="number" step="0.01" min="0.01" placeholder="৳" required />
        <select className="input" name="method">{PAY_METHODS.map((x) => <option key={x}>{x}</option>)}</select>
        <input className="input md:col-span-3" name="description" placeholder={bn ? 'কী জন্য খরচ' : 'What was it for'} required />
        <button className="btn">{bn ? 'জমা দিন' : 'Submit claim'}</button>
      </form>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-slate-500"><th className="p-2">{bn ? 'তারিখ' : 'Date'}</th><th className="p-2">{bn ? 'ক্যাটাগরি' : 'Category'}</th><th className="p-2">{bn ? 'বিবরণ' : 'Description'}</th><th className="p-2 text-right">{bn ? 'টাকা' : 'Amount'}</th><th className="p-2">{bn ? 'অবস্থা' : 'Status'}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className="border-t border-slate-200"><td className="p-2">{ymd(r.date)}</td><td className="p-2">{catName(r.category, bn)}</td><td className="p-2">{r.description}</td><td className="p-2 text-right">{tk(r.amount)}</td><td className="p-2"><span className="badge">{r.status}</span></td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}
