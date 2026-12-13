import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { HIDDEN_ROLE_KEYS, requireAdmin } from '../guard';
import { createUser, resetPassword, setUserRole, toggleUser } from '../actions';

export default async function UsersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireAdmin(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const roles = await prisma.role.findMany({ where: { orgId: a.orgId, key: { notIn: HIDDEN_ROLE_KEYS } }, orderBy: { key: 'asc' } });
  const users = await prisma.user.findMany({ where: { orgId: a.orgId, authorId: null }, include: { roles: true }, orderBy: [{ deletedAt: { sort: 'desc', nulls: 'first' } }, { name: 'asc' }] });
  const rname = (r: (typeof roles)[number]) => (bn ? r.nameBn : r.nameEn);
  const roleOf = (u: (typeof users)[number]) => roles.find((r) => r.id === u.roles[0]?.roleId);

  const rows: GridRow[] = users.map((u) => ({
    id: u.id,
    muted: !!u.deletedAt,
    values: { name: u.name, email: u.email, role: roleOf(u) ? rname(roleOf(u)!) : '-', status: u.deletedAt ? T('inactive', 'নিষ্ক্রিয়') : T('active', 'সক্রিয়'), created: u.createdAt.toISOString().slice(0, 10) },
    cells: {
      role: (
        <form action={setUserRole} className="flex gap-1">
          <input type="hidden" name="userId" value={u.id} />
          <select className="input w-auto py-1" name="roleId" defaultValue={u.roles[0]?.roleId} aria-label={T('Role', 'ভূমিকা')}>{roles.map((r) => <option key={r.id} value={r.id}>{rname(r)}</option>)}</select>
          <button className="btn-ghost py-1">{T('Save', 'সেভ')}</button>
        </form>
      ),
      password: (
        <form action={resetPassword} className="flex gap-1">
          <input type="hidden" name="userId" value={u.id} />
          <input className="input w-36 py-1" name="password" type="password" minLength={8} placeholder={T('New password', 'নতুন পাসওয়ার্ড')} required aria-label={T('New password', 'নতুন পাসওয়ার্ড')} />
          <button className="btn-ghost py-1">{T('Reset', 'রিসেট')}</button>
        </form>
      ),
      status: (
        <form action={toggleUser} className="flex items-center gap-2">
          <input type="hidden" name="userId" value={u.id} />
          <span className={`badge ${u.deletedAt ? '' : 'bg-green-100 text-green-800'}`}>{u.deletedAt ? T('inactive', 'নিষ্ক্রিয়') : T('active', 'সক্রিয়')}</span>
          <button className="btn-ghost py-1 text-xs" disabled={u.id === a.id}>{u.deletedAt ? T('Activate', 'সক্রিয় করুন') : T('Deactivate', 'নিষ্ক্রিয় করুন')}</button>
        </form>
      ),
    },
  }));

  return (
    <DataGrid
      title={T('Users', 'ব্যবহারকারী')}
      bn={bn}
      exportName="users"
      addLabel={T('Add user', 'নতুন ব্যবহারকারী')}
      addForm={
        <form action={createUser} className="grid gap-3 md:grid-cols-5">
          <input className="input" name="name" placeholder={T('Name', 'নাম')} required />
          <input className="input" name="email" type="email" placeholder="Email" required />
          <input className="input" name="password" type="password" minLength={8} placeholder={T('Password (8+)', 'পাসওয়ার্ড (৮+)')} required />
          <select className="input" name="roleId" required>{roles.map((r) => <option key={r.id} value={r.id}>{rname(r)}</option>)}</select>
          <button className="btn">{T('Create', 'যোগ করুন')}</button>
        </form>
      }
      columns={[
        { key: 'name', label: T('Name', 'নাম') },
        { key: 'email', label: 'Email', hideSm: true },
        { key: 'role', label: T('Role', 'ভূমিকা'), filter: true },
        { key: 'password', label: T('Password', 'পাসওয়ার্ড'), actions: true },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
        { key: 'created', label: T('Joined', 'যোগদান'), hideSm: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'name', dir: 'asc' }}
    />
  );
}
