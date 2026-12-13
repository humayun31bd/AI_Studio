import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { ORDER_STATUS, requireBiz, tk, ymd } from '../guard';
import { createOrder } from '../actions';

export default async function OrdersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const [orders, clients, services] = await Promise.all([
    prisma.salesOrder.findMany({ where: { orgId: a.orgId }, include: { expenses: { where: { status: { in: ['approved', 'paid'] } }, select: { amount: true } } }, orderBy: { createdAt: 'desc' }, take: 2000 }),
    prisma.client.findMany({ where: { orgId: a.orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } }),
    prisma.service.findMany({ where: { orgId: a.orgId, active: true }, orderBy: { nameEn: 'asc' } }),
  ]);
  const allClients = await prisma.client.findMany({ where: { orgId: a.orgId }, select: { id: true, nameEn: true, nameBn: true } });
  const cname = (id: string) => { const c = allClients.find((x) => x.id === id); return c ? (bn ? c.nameBn || c.nameEn : c.nameEn) : '-'; };
  const due = orders.filter((o) => o.status !== 'cancelled').reduce((t, o) => t + Number(o.total) - Number(o.paid), 0);

  const rows: GridRow[] = orders.map((o) => {
    const cost = o.expenses.reduce((t, e) => t + Number(e.amount), 0);
    const profit = Number(o.subtotal) - Number(o.discount) - cost;
    const d = Number(o.total) - Number(o.paid);
    return {
      id: o.id,
      href: `/${locale}/business/orders/${o.id}`,
      muted: o.status === 'cancelled',
      values: { no: o.no, client: cname(o.clientId), title: o.title, date: ymd(o.orderDate), status: o.status, total: Number(o.total), paid: Number(o.paid), due: d, profit },
      cells: {
        status: <span className="badge">{o.status}</span>,
        total: tk(o.total),
        paid: <span className="text-green-700">{tk(o.paid)}</span>,
        due: <span className={d > 0 ? 'text-amber-700' : ''}>{tk(d)}</span>,
        profit: <span className={profit < 0 ? 'text-red-700' : ''}>{tk(profit)}</span>,
        date: <span className="whitespace-nowrap">{ymd(o.orderDate)}</span>,
      },
    };
  });

  return (
    <DataGrid
      title={T('Orders', 'অর্ডার')}
      bn={bn}
      exportName="orders"
      toolbar={<span className="badge bg-amber-100 text-amber-800">{T('Due', 'বকেয়া')}: {tk(due)}</span>}
      addLabel={T('New order', 'নতুন অর্ডার')}
      addOpen={orders.length === 0}
      addForm={
        <>
          {services.length === 0 && <p className="mb-2 text-sm text-amber-700">{T('Add services first, or type a description and price below.', 'আগে সার্ভিস যোগ করুন (অথবা নিচে বিবরণ ও মূল্য লিখুন)।')}</p>}
          <form action={createOrder} className="space-y-3">
            <input type="hidden" name="locale" value={locale} />
            <div className="grid gap-2 md:grid-cols-5">
              <select className="input" name="clientId" required defaultValue=""><option value="" disabled>{T('Client', 'ক্লায়েন্ট')}</option>{clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}</select>
              <input className="input md:col-span-2" name="title" placeholder={T('Title (e.g. December campaign)', 'শিরোনাম (যেমন: ডিসেম্বর ক্যাম্পেইন)')} />
              <label className="text-xs">{T('Order date', 'অর্ডার তারিখ')}<input className="input" type="date" name="orderDate" defaultValue={ymd(new Date())} /></label>
              <label className="text-xs">{T('Due date', 'ডেলিভারি')}<input className="input" type="date" name="dueDate" /></label>
            </div>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="grid gap-2 md:grid-cols-6">
                <select className="input md:col-span-2" name={`line${i}.serviceId`} defaultValue=""><option value="">{T(`Service ${i + 1}`, `সার্ভিস ${i + 1}`)}</option>{services.map((v) => <option key={v.id} value={v.id}>{(bn ? v.nameBn : v.nameEn) + ' · ' + tk(v.price)}</option>)}</select>
                <input className="input md:col-span-2" name={`line${i}.description`} placeholder={T('Description (optional)', 'বিবরণ (ঐচ্ছিক)')} />
                <input className="input" name={`line${i}.qty`} type="number" step="0.01" min="0" placeholder={T('Qty', 'পরিমাণ')} defaultValue={i === 0 ? 1 : undefined} />
                <input className="input" name={`line${i}.unitPrice`} type="number" step="0.01" min="0" placeholder={T('Price (blank = list)', 'মূল্য (খালি = তালিকা)')} />
              </div>
            ))}
            <div className="grid gap-2 md:grid-cols-4">
              <input className="input" name="discount" type="number" step="0.01" min="0" placeholder={T('Discount ৳', 'ডিসকাউন্ট ৳')} />
              <select className="input" name="status" defaultValue="confirmed">{ORDER_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
              <input className="input" name="notes" placeholder={T('Notes', 'নোট')} />
              <button className="btn">{T('Create order', 'অর্ডার তৈরি')}</button>
            </div>
          </form>
        </>
      }
      columns={[
        { key: 'no', label: '#' },
        { key: 'client', label: T('Client', 'ক্লায়েন্ট'), filter: true },
        { key: 'title', label: T('Title', 'শিরোনাম'), hideSm: true },
        { key: 'date', label: T('Date', 'তারিখ') },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
        { key: 'total', label: T('Total', 'মোট'), align: 'right' },
        { key: 'paid', label: T('Paid', 'প্রাপ্ত'), align: 'right', hideSm: true },
        { key: 'due', label: T('Due', 'বকেয়া'), align: 'right' },
        { key: 'profit', label: T('Profit', 'লাভ'), align: 'right', hideSm: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'date', dir: 'desc' }}
    />
  );
}
