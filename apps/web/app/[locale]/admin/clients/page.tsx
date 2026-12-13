import { prisma } from '@ams/db';
import { requireAdmin } from '../guard';
import { saveClient, toggleClient } from '../actions';

type C = { id: string; nameEn: string; nameBn: string; email: string | null; phone: string | null; address: string | null };

function Fields({ c, bn }: { c?: C; bn: boolean }) {
  return (
    <>
      {c && <input type="hidden" name="id" value={c.id} />}
      <input className="input" name="nameEn" defaultValue={c?.nameEn} placeholder="Name (English)" required />
      <input className="input" name="nameBn" defaultValue={c?.nameBn} placeholder="নাম (বাংলা)" />
      <input className="input" name="email" type="email" defaultValue={c?.email ?? ''} placeholder="Email" />
      <input className="input" name="phone" defaultValue={c?.phone ?? ''} placeholder={bn ? 'ফোন' : 'Phone'} />
      <input className="input" name="address" defaultValue={c?.address ?? ''} placeholder={bn ? 'ঠিকানা' : 'Address'} />
    </>
  );
}

export default async function ClientsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireAdmin(locale);
  const bn = locale === 'bn';
  const clients = await prisma.client.findMany({ where: { orgId: a.orgId }, include: { _count: { select: { brands: true } } }, orderBy: [{ deletedAt: { sort: 'desc', nulls: 'first' } }, { nameEn: 'asc' }] });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{bn ? 'ক্লায়েন্ট' : 'Clients'} ({clients.filter((c) => !c.deletedAt).length})</h1>
      <details className="card">
        <summary className="cursor-pointer font-semibold">{bn ? 'নতুন ক্লায়েন্ট' : 'Add client'}</summary>
        <form action={saveClient} className="mt-3 grid gap-3 md:grid-cols-6"><Fields bn={bn} /><button className="btn">{bn ? 'যোগ করুন' : 'Create'}</button></form>
      </details>
      <ul className="space-y-2">
        {clients.map((c) => (
          <li key={c.id} className={`card ${c.deletedAt ? 'opacity-50' : ''}`}>
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-3">
                <span className="font-medium">{bn ? c.nameBn : c.nameEn}</span>
                <span className="text-sm text-slate-500">{c.email ?? '-'} · {c._count.brands} {bn ? 'ব্র্যান্ড' : 'brands'}</span>
                {c.deletedAt && <span className="badge">archived</span>}
              </summary>
              <div className="mt-3 flex flex-wrap gap-3">
                <form action={saveClient} className="grid flex-1 gap-2 md:grid-cols-6"><Fields c={c} bn={bn} /><button className="btn">{bn ? 'সেভ' : 'Save'}</button></form>
                <form action={toggleClient}><input type="hidden" name="id" value={c.id} /><button className="btn-ghost">{c.deletedAt ? (bn ? 'ফিরিয়ে আনুন' : 'Restore') : (bn ? 'আর্কাইভ' : 'Archive')}</button></form>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
