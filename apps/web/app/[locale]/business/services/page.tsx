import { prisma } from '@ams/db';
import { SERVICE_CATEGORIES, requireBiz, tk } from '../guard';
import { saveService } from '../actions';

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
  const services = await prisma.service.findMany({ where: { orgId: a.orgId }, orderBy: [{ active: 'desc' }, { category: 'asc' }, { nameEn: 'asc' }] });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{bn ? 'সার্ভিস ও মূল্য তালিকা' : 'Services & price list'} ({services.length})</h1>
      <details className="card" open={services.length === 0}>
        <summary className="cursor-pointer font-semibold">{bn ? 'নতুন সার্ভিস' : 'Add service'}</summary>
        <form action={saveService} className="mt-3 grid gap-2 md:grid-cols-4"><Fields bn={bn} /><button className="btn">{bn ? 'যোগ করুন' : 'Create'}</button></form>
      </details>
      <ul className="space-y-2">
        {services.map((v) => {
          const margin = Number(v.price) ? ((Number(v.price) - Number(v.costEstimate)) / Number(v.price)) * 100 : 0;
          return (
            <li key={v.id} className={`card ${v.active ? '' : 'opacity-50'}`}>
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-3">
                  <span className="font-medium">{bn ? v.nameBn : v.nameEn}</span>
                  <span className="badge">{v.category}</span>
                  <span className="ml-auto text-sm">{tk(v.price)} / {v.unit} · {bn ? 'মার্জিন' : 'margin'} {margin.toFixed(0)}%</span>
                </summary>
                <form action={saveService} className="mt-3 grid gap-2 md:grid-cols-4"><Fields v={v} bn={bn} /><button className="btn">{bn ? 'সেভ' : 'Save'}</button></form>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
