import { prisma } from '@ams/db';
import { EMPLOYEE_COST, catName, requireBiz, tk } from './guard';

/** Profit & loss on a cash basis: income = payments received from clients, costs = approved/paid expenses. */
export default async function PnL({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const now = new Date();
  const from = sp.from ? new Date(sp.from + 'T00:00:00Z') : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const to = sp.to ? new Date(sp.to + 'T00:00:00Z') : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  const range = { gte: from, lte: to };
  const o = a.orgId;

  const [pay, exp, orders, open, yearPay, yearExp, clients] = await Promise.all([
    prisma.orderPayment.findMany({ where: { orgId: o, receivedAt: range }, include: { order: true } }),
    prisma.expense.findMany({ where: { orgId: o, date: range, status: { in: ['approved', 'paid'] } } }),
    prisma.salesOrder.findMany({ where: { orgId: o, orderDate: range, status: { not: 'cancelled' } } }),
    prisma.salesOrder.findMany({ where: { orgId: o, status: { notIn: ['cancelled', 'draft'] } }, select: { total: true, paid: true } }),
    prisma.orderPayment.findMany({ where: { orgId: o, receivedAt: { gte: new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth() + 1, 1)) } }, select: { amount: true, receivedAt: true } }),
    prisma.expense.findMany({ where: { orgId: o, status: { in: ['approved', 'paid'] }, date: { gte: new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth() + 1, 1)) } }, select: { amount: true, date: true } }),
    prisma.client.findMany({ where: { orgId: o }, select: { id: true, nameEn: true, nameBn: true } }),
  ]);
  const sum = <T,>(xs: T[], f: (x: T) => unknown) => xs.reduce((t, x) => t + Number(f(x)), 0);
  const income = sum(pay, (p) => p.amount);
  const totalExp = sum(exp, (e) => e.amount);
  const empExp = sum(exp.filter((e) => EMPLOYEE_COST.includes(e.category)), (e) => e.amount);
  const net = income - totalExp;
  const sales = sum(orders, (x) => x.total);
  const receivable = sum(open, (x) => Number(x.total) - Number(x.paid));

  const byCat = new Map<string, number>();
  for (const e of exp) byCat.set(e.category, (byCat.get(e.category) ?? 0) + Number(e.amount));
  const byClient = new Map<string, number>();
  for (const p of pay) byClient.set(p.order.clientId, (byClient.get(p.order.clientId) ?? 0) + Number(p.amount));
  const cname = (id: string) => { const c = clients.find((x) => x.id === id); return c ? (bn ? c.nameBn : c.nameEn) : '-'; };

  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)); return d.toISOString().slice(0, 7); });
  const mIn = (m: string) => sum(yearPay.filter((p) => p.receivedAt.toISOString().startsWith(m)), (p) => p.amount);
  const mEx = (m: string) => sum(yearExp.filter((e) => e.date.toISOString().startsWith(m)), (e) => e.amount);
  const maxBar = Math.max(1, ...months.map((m) => Math.max(mIn(m), mEx(m))));

  const card = (label: string, v: number, cls = '') => (
    <div className="card"><div className="text-sm text-slate-500">{label}</div><div className={`text-2xl font-semibold ${cls}`}>{tk(v)}</div></div>
  );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <h1 className="text-2xl font-semibold">{bn ? 'লাভ-ক্ষতি' : 'Profit & loss'}</h1>
        <form className="ml-auto flex flex-wrap items-end gap-2">
          <label className="text-sm">{bn ? 'থেকে' : 'From'}<input className="input" type="date" name="from" defaultValue={from.toISOString().slice(0, 10)} /></label>
          <label className="text-sm">{bn ? 'পর্যন্ত' : 'To'}<input className="input" type="date" name="to" defaultValue={to.toISOString().slice(0, 10)} /></label>
          <button className="btn">{bn ? 'দেখুন' : 'Show'}</button>
        </form>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {card(bn ? 'আয় (প্রাপ্ত)' : 'Income (received)', income, 'text-green-700')}
        {card(bn ? 'মোট খরচ' : 'Total expenses', totalExp, 'text-red-700')}
        {card(bn ? 'কর্মী খরচ' : 'Employee cost', empExp)}
        {card(bn ? 'নিট লাভ' : 'Net profit', net, net >= 0 ? 'text-green-700' : 'text-red-700')}
        {card(bn ? 'নতুন অর্ডার (বিক্রয়)' : 'New orders (sales)', sales)}
        {card(bn ? 'বকেয়া (মোট)' : 'Receivable (all)', receivable, 'text-amber-700')}
      </div>
      <p className="text-sm text-slate-500">{bn ? 'মার্জিন' : 'Margin'}: {income ? ((net / income) * 100).toFixed(1) : '0'}% · {bn ? 'ক্যাশ ভিত্তিক: আয় = ক্লায়েন্ট থেকে প্রাপ্ত টাকা, খরচ = অনুমোদিত/পরিশোধিত খরচ' : 'Cash basis: income = money received from clients, expenses = approved or paid.'}</p>

      <section className="card">
        <h2 className="mb-3 font-semibold">{bn ? 'গত ১২ মাস' : 'Last 12 months'}</h2>
        <div className="flex h-48 items-end gap-0.5 sm:gap-2">
          {months.map((m) => (
            <div key={m} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${m}: +${tk(mIn(m))} / -${tk(mEx(m))}`}>
              <div className="flex h-40 w-full items-end gap-0.5">
                <div className="flex-1 rounded-t bg-green-500" style={{ height: `${(mIn(m) / maxBar) * 100}%` }} />
                <div className="flex-1 rounded-t bg-red-400" style={{ height: `${(mEx(m) / maxBar) * 100}%` }} />
              </div>
              <span className="text-[10px] text-slate-500">{m.slice(2)}</span>
            </div>
          ))}
        </div>
        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-slate-500"><th className="p-1">{bn ? 'মাস' : 'Month'}</th><th className="p-1 text-right">{bn ? 'আয়' : 'Income'}</th><th className="p-1 text-right">{bn ? 'খরচ' : 'Expenses'}</th><th className="p-1 text-right">{bn ? 'লাভ' : 'Profit'}</th></tr></thead>
          <tbody>{months.slice().reverse().map((m) => { const p = mIn(m) - mEx(m); return (
            <tr key={m} className="border-t border-slate-100"><td className="p-1">{m}</td><td className="p-1 text-right">{tk(mIn(m))}</td><td className="p-1 text-right">{tk(mEx(m))}</td><td className={`p-1 text-right font-medium ${p < 0 ? 'text-red-700' : 'text-green-700'}`}>{tk(p)}</td></tr>
          ); })}</tbody>
        </table>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card">
          <h2 className="mb-2 font-semibold">{bn ? 'খরচ (ক্যাটাগরি অনুযায়ী)' : 'Expenses by category'}</h2>
          {byCat.size === 0 ? <p className="text-sm text-slate-500">-</p> : (
            <ul className="space-y-1 text-sm">{[...byCat].sort((x, y) => y[1] - x[1]).map(([k, v]) => (
              <li key={k} className="flex justify-between"><span>{catName(k, bn)}</span><span>{tk(v)} · {((v / totalExp) * 100).toFixed(0)}%</span></li>
            ))}</ul>
          )}
        </section>
        <section className="card">
          <h2 className="mb-2 font-semibold">{bn ? 'আয় (ক্লায়েন্ট অনুযায়ী)' : 'Income by client'}</h2>
          {byClient.size === 0 ? <p className="text-sm text-slate-500">-</p> : (
            <ul className="space-y-1 text-sm">{[...byClient].sort((x, y) => y[1] - x[1]).map(([k, v]) => (
              <li key={k} className="flex justify-between"><span>{cname(k)}</span><span>{tk(v)}</span></li>
            ))}</ul>
          )}
        </section>
      </div>
    </div>
  );
}
