import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { EXPENSE_CATEGORIES, PAY_METHODS, catName, requireBiz, tk, ymd } from '../guard';
import { addExpense, deleteExpense, editExpense, removeReceipt, reviewExpense } from '../actions';
import { EditExpense, Receipts, ReviewButtons } from '@/components/business/ExpenseControls';

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ month?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  // month = server filter (keeps the list small); everything else is filtered in the grid
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? '') ? sp.month! : 'all';
  const range = month === 'all' ? {} : (() => { const [y, m] = month.split('-').map(Number); return { date: { gte: new Date(Date.UTC(y!, m! - 1, 1)), lte: new Date(Date.UTC(y!, m!, 0)) } }; })();
  const [list, staff, orders, pending] = await Promise.all([
    prisma.expense.findMany({ where: { orgId: a.orgId, ...range }, include: { order: { select: { no: true } } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 3000 }),
    prisma.user.findMany({ where: { orgId: a.orgId, clientId: null, authorId: null, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.salesOrder.findMany({ where: { orgId: a.orgId, status: { notIn: ['cancelled', 'completed'] } }, select: { id: true, no: true, title: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.expense.count({ where: { orgId: a.orgId, status: 'pending' } }),
  ]);
  const sname = (id: string | null) => staff.find((u) => u.id === id)?.name ?? '-';
  const counted = list.filter((r) => r.status === 'approved' || r.status === 'paid');
  const total = counted.reduce((t, r) => t + Number(r.amount), 0);
  const perEmp = new Map<string, number>();
  for (const r of counted) if (r.employeeId) perEmp.set(r.employeeId, (perEmp.get(r.employeeId) ?? 0) + Number(r.amount));
  const statusLabel: Record<string, string> = { pending: T('pending', 'অপেক্ষমাণ'), approved: T('approved', 'অনুমোদিত'), paid: T('paid', 'পরিশোধিত'), rejected: T('rejected', 'বাতিল') };

  const rows: GridRow[] = list.map((r) => ({
    id: r.id,
    muted: r.status === 'rejected',
    values: { date: ymd(r.date), month: ymd(r.date).slice(0, 7), category: catName(r.category, bn), description: `${r.description}${r.ref ? ` · ${r.ref}` : ''}${r.note ? ` · ${r.note}` : ''}`, employee: sname(r.employeeId), order: r.order?.no ?? '', amount: Number(r.amount), status: r.status },
    cells: {
      date: <span className="whitespace-nowrap">{ymd(r.date)}</span>,
      description: (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{r.description}{r.ref ? <span className="text-xs" style={{ color: 'var(--muted)' }}> · {r.ref}</span> : null}</span>
          <Receipts e={r} remove={removeReceipt} bn={bn} />
          {r.note && <span className="block w-full text-xs text-red-700">{r.note}</span>}
        </span>
      ),
      employee: r.employeeId ? <a href={`/${locale}/business/employees/${r.employeeId}`} className="no-underline hover:underline" style={{ color: 'var(--accent-ink)' }}>{sname(r.employeeId)}</a> : '-',
      amount: <span className="font-medium">{tk(r.amount)}</span>,
      status: <span className={`badge ${r.status === 'pending' ? 'bg-amber-100 text-amber-800' : r.status === 'paid' ? 'bg-green-100 text-green-800' : ''}`}>{statusLabel[r.status] ?? r.status}</span>,
      act: (
        <div className="flex items-center gap-1">
          <EditExpense e={r} action={editExpense} bn={bn} staff={staff} orders={orders} />
          <ReviewButtons e={r} review={reviewExpense} del={deleteExpense} bn={bn} />
        </div>
      ),
    },
  }));

  return (
    <DataGrid
      title={T('Expenses', 'খরচ')}
      bn={bn}
      exportName={`expenses-${month}`}
      filterLabels={{ status: statusLabel }}
      toolbar={
        <>
          <span className="badge bg-red-100 text-red-800">{tk(total)}</span>
          {pending > 0 && <span className="badge bg-amber-100 text-amber-800">{pending} {T('pending approval', 'অনুমোদনের অপেক্ষায়')}</span>}
          <form className="flex items-center gap-1">
            <input className="input w-auto py-1" type="month" name="month" defaultValue={month === 'all' ? '' : month} aria-label={T('Month', 'মাস')} />
            <button className="btn-ghost py-1 text-xs">{T('Go', 'দেখুন')}</button>
            {month !== 'all' && <a href="?" className="text-xs text-teal-700 underline">{T('all months', 'সব মাস')}</a>}
          </form>
        </>
      }
      addLabel={T('Add expense', 'নতুন খরচ')}
      addForm={
        <form action={addExpense} className="grid gap-2 md:grid-cols-4">
          <input className="input" type="date" name="date" defaultValue={ymd(new Date())} />
          <select className="input" name="category">{EXPENSE_CATEGORIES.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
          <select className="input" name="employeeId" defaultValue=""><option value="">{T('Employee (optional)', 'কর্মী (ঐচ্ছিক)')}</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <select className="input" name="orderId" defaultValue=""><option value="">{T('Order (optional)', 'অর্ডার (ঐচ্ছিক)')}</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.no} · {o.title}</option>)}</select>
          <input className="input md:col-span-2" name="description" placeholder={T('Description', 'বিবরণ')} required />
          <input className="input" name="amount" type="number" step="0.01" min="0.01" placeholder="৳" required />
          <select className="input" name="method">{PAY_METHODS.map((x) => <option key={x}>{x}</option>)}</select>
          <input className="input" name="ref" placeholder={T('Ref / voucher no.', 'রেফ / ভাউচার নং')} />
          <select className="input" name="status" defaultValue="paid">{['paid', 'approved', 'pending'].map((x) => <option key={x} value={x}>{statusLabel[x]}</option>)}</select>
          <label className="text-xs md:col-span-3">{T('Receipts (image/PDF, up to 5)', 'রসিদ (ছবি/PDF, সর্বোচ্চ ৫টি)')}<input className="input" type="file" name="receipts" accept="image/*,application/pdf" multiple /></label>
          <button className="btn">{T('Add', 'যোগ করুন')}</button>
        </form>
      }
      columns={[
        { key: 'date', label: T('Date', 'তারিখ') },
        { key: 'month', label: T('Month', 'মাস'), filter: true, hideSm: true },
        { key: 'category', label: T('Category', 'ক্যাটাগরি'), filter: true },
        { key: 'description', label: T('Description', 'বিবরণ') },
        { key: 'employee', label: T('Employee', 'কর্মী'), filter: true, hideSm: true },
        { key: 'order', label: T('Order', 'অর্ডার'), hideSm: true },
        { key: 'amount', label: T('Amount', 'টাকা'), align: 'right' },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
        { key: 'act', label: '', actions: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'date', dir: 'desc' }}
    >
      {perEmp.size > 0 && (
        <details className="card">
          <summary className="cursor-pointer font-semibold">{T('Cost per employee', 'কর্মী অনুযায়ী খরচ')}</summary>
          <ul className="mt-2 grid gap-1 text-sm md:grid-cols-3">{[...perEmp].sort((x, y) => y[1] - x[1]).map(([k, v]) => <li key={k} className="flex justify-between"><a href={`/${locale}/business/employees/${k}`} style={{ color: 'var(--accent-ink)' }}>{sname(k)}</a><span>{tk(v)}</span></li>)}</ul>
        </details>
      )}
    </DataGrid>
  );
}
