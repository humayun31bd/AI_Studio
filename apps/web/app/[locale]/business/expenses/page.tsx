import { prisma } from '@ams/db';
import { EXPENSE_CATEGORIES, PAY_METHODS, catName, requireBiz, tk, ymd } from '../guard';
import { addExpense, deleteExpense, reviewExpense } from '../actions';

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ status?: string; category?: string; employee?: string; month?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const month = sp.month ?? new Date().toISOString().slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const from = new Date(Date.UTC(y!, m! - 1, 1)), to = new Date(Date.UTC(y!, m!, 0));
  const [rows, staff, orders, pending] = await Promise.all([
    prisma.expense.findMany({
      where: { orgId: a.orgId, date: { gte: from, lte: to }, ...(sp.status ? { status: sp.status } : {}), ...(sp.category ? { category: sp.category } : {}), ...(sp.employee ? { employeeId: sp.employee } : {}) },
      include: { order: { select: { no: true } } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.user.findMany({ where: { orgId: a.orgId, clientId: null, authorId: null, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.salesOrder.findMany({ where: { orgId: a.orgId, status: { notIn: ['cancelled', 'completed'] } }, select: { id: true, no: true, title: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.expense.count({ where: { orgId: a.orgId, status: 'pending' } }),
  ]);
  const sname = (id: string | null) => staff.find((u) => u.id === id)?.name ?? '-';
  const counted = rows.filter((r) => r.status === 'approved' || r.status === 'paid');
  const total = counted.reduce((t, r) => t + Number(r.amount), 0);
  const perEmp = new Map<string, number>();
  for (const r of counted) if (r.employeeId) perEmp.set(r.employeeId, (perEmp.get(r.employeeId) ?? 0) + Number(r.amount));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{bn ? 'খরচ' : 'Expenses'}</h1>
        <span className="badge bg-red-100 text-red-800">{tk(total)}</span>
        {pending > 0 && <a href="?status=pending" className="badge bg-amber-100 text-amber-800">{pending} {bn ? 'অনুমোদনের অপেক্ষায়' : 'pending approval'}</a>}
        <form className="ml-auto flex flex-wrap gap-2">
          <input className="input" type="month" name="month" defaultValue={month} />
          <select className="input" name="category" defaultValue={sp.category ?? ''}><option value="">{bn ? 'সব ক্যাটাগরি' : 'All categories'}</option>{EXPENSE_CATEGORIES.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
          <select className="input" name="employee" defaultValue={sp.employee ?? ''}><option value="">{bn ? 'সব কর্মী' : 'All employees'}</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <select className="input" name="status" defaultValue={sp.status ?? ''}><option value="">{bn ? 'সব অবস্থা' : 'All statuses'}</option>{['pending', 'approved', 'paid', 'rejected'].map((s) => <option key={s}>{s}</option>)}</select>
          <button className="btn-ghost">{bn ? 'ফিল্টার' : 'Filter'}</button>
        </form>
      </div>

      <details className="card">
        <summary className="cursor-pointer font-semibold">{bn ? 'নতুন খরচ (বেতন, বোনাস, অফিস খরচ...)' : 'Add expense (salary, bonus, office costs...)'}</summary>
        <form action={addExpense} className="mt-3 grid gap-2 md:grid-cols-4">
          <input className="input" type="date" name="date" defaultValue={ymd(new Date())} />
          <select className="input" name="category">{EXPENSE_CATEGORIES.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
          <select className="input" name="employeeId" defaultValue=""><option value="">{bn ? 'কর্মী (ঐচ্ছিক)' : 'Employee (optional)'}</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <select className="input" name="orderId" defaultValue=""><option value="">{bn ? 'অর্ডার (ঐচ্ছিক)' : 'Order (optional)'}</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.no} · {o.title}</option>)}</select>
          <input className="input md:col-span-2" name="description" placeholder={bn ? 'বিবরণ' : 'Description'} required />
          <input className="input" name="amount" type="number" step="0.01" min="0.01" placeholder="৳" required />
          <select className="input" name="method">{PAY_METHODS.map((x) => <option key={x}>{x}</option>)}</select>
          <input className="input" name="ref" placeholder={bn ? 'রেফ / ভাউচার নং' : 'Ref / voucher no.'} />
          <select className="input" name="status" defaultValue="paid">{['paid', 'approved', 'pending'].map((x) => <option key={x}>{x}</option>)}</select>
          <button className="btn">{bn ? 'যোগ করুন' : 'Add'}</button>
        </form>
      </details>

      {perEmp.size > 0 && (
        <section className="card">
          <h2 className="mb-2 font-semibold">{bn ? 'কর্মী অনুযায়ী খরচ' : 'Cost per employee'} ({month})</h2>
          <ul className="grid gap-1 text-sm md:grid-cols-3">{[...perEmp].sort((x, y) => y[1] - x[1]).map(([k, v]) => <li key={k} className="flex justify-between"><span>{sname(k)}</span><span>{tk(v)}</span></li>)}</ul>
        </section>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500"><th className="p-2">{bn ? 'তারিখ' : 'Date'}</th><th className="p-2">{bn ? 'ক্যাটাগরি' : 'Category'}</th><th className="p-2">{bn ? 'বিবরণ' : 'Description'}</th><th className="p-2">{bn ? 'কর্মী' : 'Employee'}</th><th className="p-2">{bn ? 'অর্ডার' : 'Order'}</th><th className="p-2 text-right">{bn ? 'টাকা' : 'Amount'}</th><th className="p-2">{bn ? 'অবস্থা' : 'Status'}</th><th className="p-2" /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-t border-slate-200 ${r.status === 'rejected' ? 'opacity-50' : ''}`}>
                <td className="p-2 whitespace-nowrap">{ymd(r.date)}</td>
                <td className="p-2">{catName(r.category, bn)}</td>
                <td className="p-2">{r.description}{r.ref ? <span className="text-slate-500"> · {r.ref}</span> : null}</td>
                <td className="p-2">{sname(r.employeeId)}</td>
                <td className="p-2">{r.order?.no ?? '-'}</td>
                <td className="p-2 text-right font-medium">{tk(r.amount)}</td>
                <td className="p-2"><span className={`badge ${r.status === 'pending' ? 'bg-amber-100 text-amber-800' : ''}`}>{r.status}</span></td>
                <td className="p-2">
                  <div className="flex gap-1">
                    {r.status === 'pending' && <>
                      <form action={reviewExpense}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="approved" /><button className="btn-ghost text-xs">{bn ? 'অনুমোদন' : 'Approve'}</button></form>
                      <form action={reviewExpense}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="rejected" /><button className="btn-ghost text-xs">{bn ? 'বাতিল' : 'Reject'}</button></form>
                    </>}
                    {r.status === 'approved' && <form action={reviewExpense}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="paid" /><button className="btn-ghost text-xs">{bn ? 'পরিশোধিত' : 'Mark paid'}</button></form>}
                    <form action={deleteExpense}><input type="hidden" name="id" value={r.id} /><button className="text-xs text-red-600 hover:underline">✕</button></form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
