import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { SERVICE_CATEGORIES, requireBiz, tk } from '../guard';
import { saveService, deleteService, toggleService } from '../actions';
import { RowActions } from '@/components/RowActions';

type S = { id: string; code: string | null; category: string; nameEn: string; nameBn: string; unit: string; price: unknown; costEstimate: unknown; vatPct: unknown; active: boolean };

function Fields({ v, bn }: { v?: S; bn: boolean }) {
  return (
    <>
      {v && <input type="hidden" name="id" value={v.id} />}
      <input className="input" name="nameEn" defaultValue={v?.nameEn} placeholder="Service name (English)" required />
      <input className="input" name="nameBn" defaultValue={v?.nameBn} placeholder="সার্ভিসের নাম (বাংলা)" />
      <select className="input" name="category" defaultValue={v?.category ?? 'video'}>{SERVICE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      <select className="input" name="unit" defaultValue={v?.unit ?? 'item'}>{['item', 'month', 'post', 'minute', 'hour'].map((c) => <option key={c}>{c}</option>)}</select>
      <input className="input" name="price" type="number" step="0.01" min="0" defaultValue={v ? String(v.price) : ''} placeholder={bn ? 'মূল্য ৳' : 'Price ৳'} required />
      <input className="input" name="costEstimate" type="number" step="0.01" min="0" defaultValue={v ? String(v.costEstimate) : ''} placeholder={bn ? 'আনুমানিক খরচ ৳' : 'Est. cost ৳'} />
      <input className="input" name="vatPct" type="number" step="0.01" min="0" max="100" defaultValue={v ? String(v.vatPct) : '15'} placeholder="VAT %" />
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="active" defaultChecked={v?.active ?? true} />{bn ? 'সক্রিয়' : 'Active'}</label>
    </>
  );
}

export default async function ServicesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const services = await prisma.service.findMany({ where: { orgId: a.orgId }, orderBy: [{ active: 'desc' }, { category: 'asc' }, { nameEn: 'asc' }] });
  const rows: GridRow[] = services.map((v) => {
    const margin = Number(v.price) ? Math.round(((Number(v.price) - Number(v.costEstimate)) / Number(v.price)) * 100) : 0;
    return {
      id: v.id,
      muted: !v.active,
      values: { name: bn ? v.nameBn || v.nameEn : v.nameEn, category: v.category, unit: v.unit, price: Number(v.price), cost: Number(v.costEstimate), margin, vat: Number(v.vatPct), status: v.active ? T('active', 'সক্রিয়') : T('inactive', 'নিষ্ক্রিয়') },
      cells: {
        name: <span className="font-medium">{bn ? v.nameBn || v.nameEn : v.nameEn}</span>,
        category: <span className="badge">{v.category}</span>,
        price: tk(v.price),
        cost: tk(v.costEstimate),
        margin: <span className={margin < 20 ? 'text-red-700' : 'text-green-700'}>{margin}%</span>,
        vat: `${Number(v.vatPct)}%`,
        edit: (
          <RowActions
            bn={bn}
            items={[
              { label: T('Edit', 'এডিট'), icon: 'edit', dialogTitle: `${T('Edit', 'এডিট')}: ${v.nameEn}`, dialog: <form action={saveService} className="grid gap-2 md:grid-cols-2"><Fields v={v} bn={bn} /><button className="btn md:col-span-2">{T('Save', 'সেভ')}</button></form> },
              { label: v.active ? T('Deactivate', 'নিষ্ক্রিয় করুন') : T('Activate', 'সক্রিয় করুন'), icon: v.active ? 'ban' : 'ok', action: toggleService, fields: { id: v.id } },
              { label: T('Delete', 'মুছুন'), icon: 'trash', danger: true, action: deleteService, fields: { id: v.id }, confirm: T(`Delete "${v.nameEn}"? Only possible if no order uses it.`, `"${v.nameBn || v.nameEn}" মুছবেন? কোনো অর্ডারে ব্যবহৃত না হলেই সম্ভব।`) },
            ]}
          />
        ),
      },
    };
  });
  return (
    <DataGrid
      title={T('Services & price list', 'সার্ভিস ও মূল্য তালিকা')}
      bn={bn}
      exportName="services"
      addLabel={T('Add service', 'নতুন সার্ভিস')}
      addOpen={services.length === 0}
      addForm={<form action={saveService} className="grid gap-2 md:grid-cols-4"><Fields bn={bn} /><button className="btn">{T('Create', 'যোগ করুন')}</button></form>}
      columns={[
        { key: 'name', label: T('Service', 'সার্ভিস') },
        { key: 'category', label: T('Category', 'ক্যাটাগরি'), filter: true },
        { key: 'unit', label: T('Unit', 'একক'), filter: true, hideSm: true },
        { key: 'price', label: T('Price', 'মূল্য'), align: 'right' },
        { key: 'cost', label: T('Est. cost', 'খরচ'), align: 'right', hideSm: true },
        { key: 'margin', label: T('Margin', 'মার্জিন'), align: 'right' },
        { key: 'vat', label: 'VAT', align: 'right', hideSm: true },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true, hideSm: true },
        { key: 'edit', label: '', actions: true },
      ]}
      rows={rows}
    />
  );
}
