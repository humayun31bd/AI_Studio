import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { EXPENSE_CATEGORIES, PAY_METHODS, catName, tk, ymd } from '../../business/guard';
import { claimExpense } from '../../business/actions';

/** Employee self-service: submit expense claims and see their status. */
export default async function MyExpenses({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const list = await prisma.expense.findMany({ where: { orgId: a.orgId, employeeId: a.id }, orderBy: { date: 'desc' }, take: 1000 });
  const claimable = EXPENSE_CATEGORIES.filter(([k]) => !['salary', 'bonus', 'commission', 'rent'].includes(k));
  const rows: GridRow[] = list.map((r) => ({
    id: r.id,
    muted: r.status === 'rejected',
    values: { date: ymd(r.date), category: catName(r.category, bn), description: r.description, amount: Number(r.amount), status: r.status },
    cells: { amount: tk(r.amount), status: <span className={`badge ${r.status === 'pending' ? 'bg-amber-100 text-amber-800' : r.status === 'paid' ? 'bg-green-100 text-green-800' : ''}`}>{r.status}</span> },
  }));
  return (
    <DataGrid
      title={T('My expenses & claims', 'আমার খরচ / বিল')}
      bn={bn}
      exportName="my-expenses"
      addLabel={T('Submit claim', 'বিল জমা দিন')}
      addOpen={list.length === 0}
      addForm={
        <form action={claimExpense} className="grid gap-2 md:grid-cols-4">
          <input className="input" type="date" name="date" defaultValue={ymd(new Date())} />
          <select className="input" name="category">{claimable.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
          <input className="input" name="amount" type="number" step="0.01" min="0.01" placeholder="৳" required />
          <select className="input" name="method">{PAY_METHODS.map((x) => <option key={x}>{x}</option>)}</select>
          <input className="input md:col-span-3" name="description" placeholder={T('What was it for', 'কী জন্য খরচ')} required />
          <button className="btn">{T('Submit claim', 'জমা দিন')}</button>
        </form>
      }
      columns={[
        { key: 'date', label: T('Date', 'তারিখ') },
        { key: 'category', label: T('Category', 'ক্যাটাগরি'), filter: true },
        { key: 'description', label: T('Description', 'বিবরণ') },
        { key: 'amount', label: T('Amount', 'টাকা'), align: 'right' },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'date', dir: 'desc' }}
    />
  );
}
