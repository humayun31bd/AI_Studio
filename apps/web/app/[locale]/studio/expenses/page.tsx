import Link from 'next/link';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { EditExpense, Receipts } from '@/components/business/ExpenseControls';
import { EXPENSE_CATEGORIES, PAY_METHODS, catName, tk, ymd } from '../../business/guard';
import { claimExpense, editMyClaim, removeMyReceipt, withdrawClaim } from '../../business/actions';

/** Employee self-service: submit claims with receipts, edit or withdraw while pending, see decisions and payslip. */
export default async function MyExpenses({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const list = await prisma.expense.findMany({ where: { orgId: a.orgId, employeeId: a.id }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 1000 });
  const claimable = EXPENSE_CATEGORIES.filter(([k]) => !['salary', 'bonus', 'commission', 'rent'].includes(k));
  const statusLabel: Record<string, string> = { pending: T('pending', 'অপেক্ষমাণ'), approved: T('approved, to be paid', 'অনুমোদিত, পরিশোধ বাকি'), paid: T('paid', 'পরিশোধিত'), rejected: T('rejected', 'বাতিল') };
  const sum = (st: string) => list.filter((r) => r.status === st).reduce((t, r) => t + Number(r.amount), 0);
  const rows: GridRow[] = list.map((r) => {
    const mine = r.createdBy === a.id && r.status === 'pending';
    return {
      id: r.id,
      muted: r.status === 'rejected',
      values: { date: ymd(r.date), category: catName(r.category, bn), description: `${r.description}${r.note ? ` · ${r.note}` : ''}`, amount: Number(r.amount), status: r.status },
      cells: {
        description: (
          <span className="flex flex-wrap items-center gap-1.5">
            <span>{r.description}</span>
            <Receipts e={r} remove={mine ? removeMyReceipt : undefined} bn={bn} />
            {r.status === 'rejected' && r.note && <span className="block w-full text-xs text-red-700">{T('Reason', 'কারণ')}: {r.note}</span>}
          </span>
        ),
        amount: tk(r.amount),
        status: <span className={`badge ${r.status === 'pending' ? 'bg-amber-100 text-amber-800' : r.status === 'paid' ? 'bg-green-100 text-green-800' : ''}`}>{statusLabel[r.status] ?? r.status}</span>,
        act: mine ? (
          <div className="flex items-center gap-1">
            <EditExpense e={r} action={editMyClaim} bn={bn} ownClaim />
            <form action={withdrawClaim}><input type="hidden" name="id" value={r.id} /><button className="px-1 text-xs text-red-600 hover:underline">{T('Withdraw', 'প্রত্যাহার')}</button></form>
          </div>
        ) : null,
      },
    };
  });
  return (
    <DataGrid
      title={T('My expenses & claims', 'আমার খরচ / বিল')}
      bn={bn}
      exportName="my-expenses"
      toolbar={<Link href={`/${locale}/studio/payslip`} className="btn-ghost py-1 text-xs no-underline">{T('My payslip', 'আমার পে-স্লিপ')}</Link>}
      addLabel={T('Submit claim', 'বিল জমা দিন')}
      addOpen={list.length === 0}
      addForm={
        <form action={claimExpense} className="grid gap-2 md:grid-cols-4">
          <input className="input" type="date" name="date" defaultValue={ymd(new Date())} />
          <select className="input" name="category">{claimable.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
          <input className="input" name="amount" type="number" step="0.01" min="0.01" placeholder="৳" required />
          <select className="input" name="method">{PAY_METHODS.map((x) => <option key={x}>{x}</option>)}</select>
          <input className="input md:col-span-2" name="description" placeholder={T('What was it for', 'কী জন্য খরচ')} required />
          <label className="text-xs md:col-span-2">{T('Receipt photo / PDF', 'রসিদের ছবি / PDF')}<input className="input" type="file" name="receipts" accept="image/*,application/pdf" capture="environment" multiple /></label>
          <button className="btn md:col-start-4">{T('Submit claim', 'জমা দিন')}</button>
        </form>
      }
      columns={[
        { key: 'date', label: T('Date', 'তারিখ') },
        { key: 'category', label: T('Category', 'ক্যাটাগরি'), filter: true },
        { key: 'description', label: T('Description', 'বিবরণ') },
        { key: 'amount', label: T('Amount', 'টাকা'), align: 'right' },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
        { key: 'act', label: '', actions: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'date', dir: 'desc' }}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="card"><p className="eyebrow">{T('Waiting for approval', 'অনুমোদনের অপেক্ষায়')}</p><p className="mt-1 text-xl font-semibold tabular-nums">{tk(sum('pending'))}</p></div>
        <div className="card"><p className="eyebrow">{T('Approved, to be paid', 'অনুমোদিত, পাওনা')}</p><p className="mt-1 text-xl font-semibold tabular-nums" style={sum('approved') ? { color: 'var(--clay)' } : undefined}>{tk(sum('approved'))}</p></div>
        <div className="card"><p className="eyebrow">{T('Paid to you (all time)', 'মোট পেয়েছেন')}</p><p className="mt-1 text-xl font-semibold tabular-nums">{tk(sum('paid'))}</p></div>
      </div>
    </DataGrid>
  );
}
