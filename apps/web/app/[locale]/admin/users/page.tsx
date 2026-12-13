import { prisma } from '@ams/db';
import { HIDDEN_ROLE_KEYS, requireAdmin } from '../guard';
import { createUser, resetPassword, setUserRole, toggleUser } from '../actions';

export default async function UsersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string }> }) {
  const { locale } = await params;
  const { q } = await searchParams;
  const a = await requireAdmin(locale);
  const bn = locale === 'bn';
  const roles = await prisma.role.findMany({ where: { orgId: a.orgId, key: { notIn: HIDDEN_ROLE_KEYS } }, orderBy: { key: 'asc' } });
  const users = await prisma.user.findMany({
    where: { orgId: a.orgId, authorId: null, ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] } : {}) },
    include: { roles: true },
    orderBy: [{ deletedAt: { sort: 'desc', nulls: 'first' } }, { name: 'asc' }],
  });
  const rname = (r: (typeof roles)[number]) => (bn ? r.nameBn : r.nameEn);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{bn ? 'ব্যবহারকারী' : 'Users'} ({users.length})</h1>
        <form className="ml-auto flex gap-2"><input className="input" name="q" defaultValue={q} placeholder={bn ? 'নাম বা ইমেইল' : 'Search name or email'} /><button className="btn-ghost">{bn ? 'খুঁজুন' : 'Search'}</button></form>
      </div>

      <details className="card">
        <summary className="cursor-pointer font-semibold">{bn ? 'নতুন ব্যবহারকারী' : 'Add user'}</summary>
        <form action={createUser} className="mt-3 grid gap-3 md:grid-cols-5">
          <input className="input" name="name" placeholder={bn ? 'নাম' : 'Name'} required />
          <input className="input" name="email" type="email" placeholder="Email" required />
          <input className="input" name="password" type="password" minLength={8} placeholder={bn ? 'পাসওয়ার্ড (৮+)' : 'Password (8+)'} required />
          <select className="input" name="roleId" required>{roles.map((r) => <option key={r.id} value={r.id}>{rname(r)}</option>)}</select>
          <button className="btn">{bn ? 'যোগ করুন' : 'Create'}</button>
        </form>
      </details>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500"><th className="p-2">{bn ? 'নাম' : 'Name'}</th><th className="p-2">Email</th><th className="p-2">{bn ? 'ভূমিকা' : 'Role'}</th><th className="p-2">{bn ? 'পাসওয়ার্ড' : 'Password'}</th><th className="p-2">{bn ? 'অবস্থা' : 'Status'}</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={`border-t border-slate-200 ${u.deletedAt ? 'opacity-50' : ''}`}>
                <td className="p-2 font-medium">{u.name}</td>
                <td className="p-2">{u.email}</td>
                <td className="p-2">
                  <form action={setUserRole} className="flex gap-1">
                    <input type="hidden" name="userId" value={u.id} />
                    <select className="input py-1" name="roleId" defaultValue={u.roles[0]?.roleId}>{roles.map((r) => <option key={r.id} value={r.id}>{rname(r)}</option>)}</select>
                    <button className="btn-ghost">{bn ? 'সেভ' : 'Save'}</button>
                  </form>
                </td>
                <td className="p-2">
                  <form action={resetPassword} className="flex gap-1">
                    <input type="hidden" name="userId" value={u.id} />
                    <input className="input w-36 py-1" name="password" type="password" minLength={8} placeholder={bn ? 'নতুন পাসওয়ার্ড' : 'New password'} required />
                    <button className="btn-ghost">{bn ? 'রিসেট' : 'Reset'}</button>
                  </form>
                </td>
                <td className="p-2">
                  <form action={toggleUser}>
                    <input type="hidden" name="userId" value={u.id} />
                    <button className="btn-ghost" disabled={u.id === a.id}>{u.deletedAt ? (bn ? 'সক্রিয় করুন' : 'Activate') : (bn ? 'নিষ্ক্রিয় করুন' : 'Deactivate')}</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
