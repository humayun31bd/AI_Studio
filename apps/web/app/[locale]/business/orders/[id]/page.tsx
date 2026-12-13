import { notFound } from 'next/navigation';
import { prisma } from '@ams/db';
import { EXPENSE_CATEGORIES, ORDER_STATUS, PAY_METHODS, catName, requireBiz, tk, ymd } from '../../guard';
import { addExpense, addPayment, deletePayment, setOrderStatus } from '../../actions';

export default async function OrderDetail({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const o = await prisma.salesOrder.findFirst({ where: { id, orgId: a.orgId }, include: { lines: true, payments: { orderBy: { receivedAt: 'desc' } }, expenses: { orderBy: { date: 'desc' } } } });
  if (!o) notFound();
  const [client, staff] = await Promise.all([
    prisma.client.findUnique({ where: { id: o.clientId } }),
    prisma.user.findMany({ where: { orgId: a.orgId, clientId: null, authorId: null, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  const sname = (uid: string | null) => staff.find((u) => u.id === uid)?.name ?? '-';
  const cost = o.expenses.filter((e) => e.status === 'approved' || e.status === 'paid').reduce((t, e) => t + Number(e.amount), 0);
  const revenue = Number(o.subtotal) - Number(o.discount);
  const profit = revenue - cost;
  const due = Number(o.total) - Number(o.paid);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{o.no} · {o.title}</h1>
        <span className="text-slate-500">{client ? (bn ? client.nameBn : client.nameEn) : ''}</span>
        <form action={setOrderStatus} className="ml-auto flex gap-2">
          <input type="hidden" name="id" value={o.id} />
          <select className="input" name="status" defaultValue={o.status}>{ORDER_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
          <button className="btn-ghost">{bn ? 'আপডেট' : 'Update'}</button>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          [bn ? 'মোট (ভ্যাট সহ)' : 'Total (incl. VAT)', o.total, ''],
          [bn ? 'প্রাপ্ত' : 'Received', o.paid, 'text-green-700'],
          [bn ? 'বকেয়া' : 'Due', due, due > 0 ? 'text-amber-700' : ''],
          [bn ? 'খরচ' : 'Costs', cost, 'text-red-700'],
          [bn ? 'লাভ (ভ্যাট ছাড়া)' : 'Profit (excl. VAT)', profit, profit < 0 ? 'text-red-700' : 'text-green-700'],
        ].map(([l, v, c]) => <div key={String(l)} className="card"><div className="text-sm text-slate-500">{String(l)}</div><div className={`text-xl font-semibold ${c}`}>{tk(v)}</div></div>)}
      </div>

      <section className="card">
        <h2 className="mb-2 font-semibold">{bn ? 'সার্ভিস' : 'Services'}</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500"><th className="p-1">{bn ? 'বিবরণ' : 'Description'}</th><th className="p-1 text-right">{bn ? 'পরিমাণ' : 'Qty'}</th><th className="p-1 text-right">{bn ? 'মূল্য' : 'Price'}</th><th className="p-1 text-right">VAT</th><th className="p-1 text-right">{bn ? 'মোট' : 'Total'}</th></tr></thead>
          <tbody>
            {o.lines.map((l) => <tr key={l.id} className="border-t border-slate-100"><td className="p-1">{l.description}</td><td className="p-1 text-right">{Number(l.qty)}</td><td className="p-1 text-right">{tk(l.unitPrice)}</td><td className="p-1 text-right">{tk(l.vat)}</td><td className="p-1 text-right">{tk(l.total)}</td></tr>)}
            {Number(o.discount) > 0 && <tr className="border-t"><td className="p-1" colSpan={4}>{bn ? 'ডিসকাউন্ট' : 'Discount'}</td><td className="p-1 text-right">-{tk(o.discount)}</td></tr>}
            <tr className="border-t font-semibold"><td className="p-1" colSpan={4}>{bn ? 'সর্বমোট' : 'Grand total'}</td><td className="p-1 text-right">{tk(o.total)}</td></tr>
          </tbody>
        </table>
        {o.notes && <p className="mt-2 text-sm text-slate-500">{o.notes}</p>}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card space-y-3">
          <h2 className="font-semibold">{bn ? 'আয় / পেমেন্ট' : 'Income / payments'}</h2>
          <form action={addPayment} className="grid gap-2 md:grid-cols-5">
            <input type="hidden" name="orderId" value={o.id} />
            <input className="input" name="amount" type="number" step="0.01" min="0.01" defaultValue={due > 0 ? due.toFixed(2) : ''} placeholder="৳" required />
            <select className="input" name="method">{PAY_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
            <input className="input" name="ref" placeholder={bn ? 'TrxID / রেফ' : 'TrxID / ref'} />
            <input className="input" type="date" name="receivedAt" defaultValue={ymd(new Date())} />
            <button className="btn">{bn ? 'যোগ' : 'Add'}</button>
          </form>
          <ul className="space-y-1 text-sm">
            {o.payments.map((p) => (
              <li key={p.id} className="flex items-center gap-2 border-t border-slate-100 pt-1">
                <span>{ymd(p.receivedAt)}</span><span className="badge">{p.method}</span><span className="text-slate-500">{p.ref}</span>
                <span className="ml-auto font-medium text-green-700">{tk(p.amount)}</span>
                <form action={deletePayment}><input type="hidden" name="id" value={p.id} /><button className="text-xs text-red-600 hover:underline">✕</button></form>
              </li>
            ))}
          </ul>
        </section>

        <section className="card space-y-3">
          <h2 className="font-semibold">{bn ? 'এই অর্ডারের খরচ' : 'Costs for this order'}</h2>
          <form action={addExpense} className="grid gap-2 md:grid-cols-3">
            <input type="hidden" name="orderId" value={o.id} />
            <select className="input" name="category">{EXPENSE_CATEGORIES.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
            <select className="input" name="employeeId" defaultValue=""><option value="">{bn ? 'কর্মী (ঐচ্ছিক)' : 'Employee (optional)'}</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
            <input className="input" name="amount" type="number" step="0.01" min="0.01" placeholder="৳" required />
            <input className="input md:col-span-2" name="description" placeholder={bn ? 'বিবরণ' : 'Description'} />
            <button className="btn">{bn ? 'যোগ' : 'Add'}</button>
          </form>
          <ul className="space-y-1 text-sm">
            {o.expenses.map((e) => (
              <li key={e.id} className="flex items-center gap-2 border-t border-slate-100 pt-1">
                <span>{ymd(e.date)}</span><span className="badge">{catName(e.category, bn)}</span><span>{e.description}</span><span className="text-slate-500">{sname(e.employeeId)}</span>
                <span className="ml-auto font-medium text-red-700">{tk(e.amount)}</span><span className="badge">{e.status}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
