import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { requireAdmin } from '../guard';
import { saveClient, toggleClient } from '../actions';
import { RowActions } from '@/components/RowActions';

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
  const T = (en: string, b: string) => (bn ? b : en);
  const clients = await prisma.client.findMany({ where: { orgId: a.orgId }, include: { _count: { select: { brands: true } } }, orderBy: [{ deletedAt: { sort: 'desc', nulls: 'first' } }, { nameEn: 'asc' }] });
  const rows: GridRow[] = clients.map((c) => ({
    id: c.id,
    muted: !!c.deletedAt,
    values: { name: bn ? c.nameBn || c.nameEn : c.nameEn, other: bn ? c.nameEn : c.nameBn, email: c.email, phone: c.phone, brands: c._count.brands, status: c.deletedAt ? T('archived', 'আর্কাইভ') : T('active', 'সক্রিয়') },
    cells: {
      status: <span className={`badge ${c.deletedAt ? '' : 'bg-green-100 text-green-800'}`}>{c.deletedAt ? T('archived', 'আর্কাইভ') : T('active', 'সক্রিয়')}</span>,
      edit: (
        <RowActions
          bn={bn}
          items={[
            { label: T('Edit', 'এডিট'), icon: 'edit', dialogTitle: `${T('Edit', 'এডিট')}: ${c.nameEn}`, dialog: <form action={saveClient} className="grid gap-2 md:grid-cols-2"><Fields c={c} bn={bn} /><button className="btn">{T('Save', 'সেভ')}</button></form> },
            c.deletedAt
              ? { label: T('Restore', 'ফিরিয়ে আনুন'), icon: 'undo', action: toggleClient, fields: { id: c.id } }
              : { label: T('Archive', 'আর্কাইভ'), icon: 'trash', danger: true, action: toggleClient, fields: { id: c.id }, confirm: T(`Archive ${c.nameEn}? It can be restored later.`, `${c.nameBn || c.nameEn} আর্কাইভ করবেন? পরে ফিরিয়ে আনা যাবে।`) },
          ]}
        />
      ),
    },
  }));
  return (
    <DataGrid
      title={T('Clients', 'ক্লায়েন্ট')}
      bn={bn}
      exportName="clients"
      addLabel={T('Add client', 'নতুন ক্লায়েন্ট')}
      addOpen={clients.length === 0}
      addForm={<form action={saveClient} className="grid gap-3 md:grid-cols-6"><Fields bn={bn} /><button className="btn">{T('Create', 'যোগ করুন')}</button></form>}
      columns={[
        { key: 'name', label: T('Name', 'নাম') },
        { key: 'other', label: bn ? 'English' : 'বাংলা', hideSm: true },
        { key: 'email', label: 'Email', hideSm: true },
        { key: 'phone', label: T('Phone', 'ফোন') },
        { key: 'brands', label: T('Brands', 'ব্র্যান্ড'), align: 'right' },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
        { key: 'edit', label: '', actions: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'name', dir: 'asc' }}
    />
  );
}
