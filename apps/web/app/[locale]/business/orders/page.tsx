import Link from 'next/link';
import { prisma } from '@ams/db';
import { ORDER_STATUS, requireBiz, tk, ymd } from '../guard';
import { createOrder } from '../actions';

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ status?: string; client?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const [orders, clients, services] = await Promise.all([
    prisma.salesOrder.findMany({ where: { orgId: a.orgId, ...(sp.status ? { status: sp.status } : {}), ...(sp.client ? { clientId: sp.client } : {}) }, include: { expenses: { where: { status: { in: ['approved', 'paid'] } }, select: { amount: true } } }, orderBy: { createdAt: 'desc' }, take: 300 }),
    prisma.client.findMany({ where: { orgId: a.orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } }),
    prisma.service.findMany({ where: { orgId: a.orgId, active: true }, orderBy: { nameEn: 'asc' } }),
  ]);
  const cname = (id: string) => { const c = clients.find((x) => x.id === id); return c ? (bn ? c.nameBn : c.nameEn) : '-'; };
  const due = orders.filter((o) => o.status !== 'cancelled').reduce((t, o) => t + Number(o.total) - Number(o.paid), 0);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{bn ? 'অর্ডার' : 'Orders'} ({orders.length})</h1>
        <span className="badge bg-amber-100 text-amber-800">{bn ? 'বকেয়া' : 'Due'}: {tk(due)}</span>
        <form className="ml-auto flex gap-2">
          <select className="input" name="client" defaultValue={sp.client ?? ''}><option value="">{bn ? 'সব ক্লায়েন্ট' : 'All clients'}</option>{clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}</select>
          <select className="input" name="status" defaultValue={sp.status ?? ''}><option value="">{bn ? 'সব অবস্থা' : 'All statuses'}</option>{ORDER_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
          <button className="btn-ghost">{bn ? 'ফিল্টার' : 'Filter'}</button>
        </form>
      </div>

      <details className="card" open={orders.length === 0}>
        <summary className="cursor-pointer font-semibold">{bn ? 'নতুন অর্ডার' : 'New order'}</summary>
        {services.length === 0 && <p className="mt-2 text-sm text-amber-700">{bn ? 'আগে সার্ভিস যোগ করুন (অথবা নিচে বিবরণ ও মূল্য লিখুন)।' : 'Add services first, or type a description and price below.'}</p>}
        <form action={createOrder} className="mt-3 space-y-3">
          <input type="hidden" name="locale" value={locale} />
          <div className="grid gap-2 md:grid-cols-5">
            <select className="input" name="clientId" required defaultValue=""><option value="" disabled>{bn ? 'ক্লায়েন্ট' : 'Client'}</option>{clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}</select>
            <input className="input md:col-span-2" name="title" placeholder={bn ? 'শিরোনাম (যেমন: ডিসেম্বর ক্যাম্পেইন)' : 'Title (e.g. December campaign)'} />
            <label className="text-xs">{bn ? 'অর্ডার তারিখ' : 'Order date'}<input className="input" type="date" name="orderDate" defaultValue={ymd(new Date())} /></label>
            <label className="text-xs">{bn ? 'ডেলিভারি' : 'Due date'}<input className="input" type="date" name="dueDate" /></label>
          </div>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="grid gap-2 md:grid-cols-6">
              <select className="input md:col-span-2" name={`line${i}.serviceId`} defaultValue=""><option value="">{bn ? `সার্ভিস ${i + 1}` : `Service ${i + 1}`}</option>{services.map((v) => <option key={v.id} value={v.id}>{(bn ? v.nameBn : v.nameEn) + ' · ' + tk(v.price)}</option>)}</select>
              <input className="input md:col-span-2" name={`line${i}.description`} placeholder={bn ? 'বিবরণ (ঐচ্ছিক)' : 'Description (optional)'} />
              <input className="input" name={`line${i}.qty`} type="number" step="0.01" min="0" placeholder={bn ? 'পরিমাণ' : 'Qty'} defaultValue={i === 0 ? 1 : undefined} />
              <input className="input" name={`line${i}.unitPrice`} type="number" step="0.01" min="0" placeholder={bn ? 'মূল্য (খালি = তালিকা)' : 'Price (blank = list)'} />
            </div>
          ))}
          <div className="grid gap-2 md:grid-cols-4">
            <input className="input" name="discount" type="number" step="0.01" min="0" placeholder={bn ? 'ডিসকাউন্ট ৳' : 'Discount ৳'} />
            <select className="input" name="status" defaultValue="confirmed">{ORDER_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
            <input className="input" name="notes" placeholder={bn ? 'নোট' : 'Notes'} />
            <button className="btn">{bn ? 'অর্ডার তৈরি' : 'Create order'}</button>
          </div>
        </form>
      </details>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500"><th className="p-2">#</th><th className="p-2">{bn ? 'ক্লায়েন্ট' : 'Client'}</th><th className="p-2">{bn ? 'শিরোনাম' : 'Title'}</th><th className="p-2">{bn ? 'তারিখ' : 'Date'}</th><th className="p-2">{bn ? 'অবস্থা' : 'Status'}</th><th className="p-2 text-right">{bn ? 'মোট' : 'Total'}</th><th className="p-2 text-right">{bn ? 'প্রাপ্ত' : 'Paid'}</th><th className="p-2 text-right">{bn ? 'বকেয়া' : 'Due'}</th><th className="p-2 text-right">{bn ? 'লাভ' : 'Profit'}</th></tr></thead>
          <tbody>
            {orders.map((o) => {
              const cost = o.expenses.reduce((t, e) => t + Number(e.amount), 0);
              const profit = Number(o.subtotal) - Number(o.discount) - cost;
              return (
                <tr key={o.id} className="border-t border-slate-200 hover:bg-slate-50">
                  <td className="p-2"><Link className="font-medium text-teal-700 hover:underline" href={`/${locale}/business/orders/${o.id}`}>{o.no}</Link></td>
                  <td className="p-2">{cname(o.clientId)}</td>
                  <td className="p-2">{o.title}</td>
                  <td className="p-2 whitespace-nowrap">{ymd(o.orderDate)}</td>
                  <td className="p-2"><span className="badge">{o.status}</span></td>
                  <td className="p-2 text-right">{tk(o.total)}</td>
                  <td className="p-2 text-right text-green-700">{tk(o.paid)}</td>
                  <td className="p-2 text-right text-amber-700">{tk(Number(o.total) - Number(o.paid))}</td>
                  <td className={`p-2 text-right ${profit < 0 ? 'text-red-700' : ''}`}>{tk(profit)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
