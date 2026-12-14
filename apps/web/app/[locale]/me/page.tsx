import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { changePassword, saveProfile } from './actions';

export const dynamic = 'force-dynamic';

/** Personal settings for any signed-in user: name, phone, preferred language, password. */
export default async function MyProfile({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: a.id }, include: { roles: { include: { role: true } } } });
  const roles = u.roles.map((r) => (bn ? r.role.nameBn : r.role.nameEn)).join(', ');
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="flex items-center gap-4">
        <span className="grid h-14 w-14 place-items-center rounded-full text-lg font-semibold" style={{ background: 'var(--clay-soft)', color: 'var(--clay)' }}>
          {u.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
        </span>
        <div>
          <h1 className="text-[28px] leading-tight">{T('My profile', 'আমার প্রোফাইল')}</h1>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>{[u.email.endsWith('@noemail.local') ? null : u.email, roles, u.employeeCode, u.designation].filter(Boolean).join(' · ')}</p>
        </div>
      </header>

      <form action={saveProfile} className="card grid gap-3 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">{T('Details', 'তথ্য')}</h2>
        <label className="text-sm">{T('Name', 'নাম')}<input className="input w-full" name="name" defaultValue={u.name} required maxLength={120} autoComplete="name" /></label>
        <label className="text-sm">{T('Phone', 'ফোন')}<input className="input w-full" name="phone" defaultValue={u.phone ?? ''} maxLength={30} inputMode="tel" autoComplete="tel" /></label>
        <label className="text-sm">{T('Preferred language', 'পছন্দের ভাষা')}
          <select className="input w-full" name="locale" defaultValue={u.locale}><option value="bn">বাংলা</option><option value="en">English</option></select>
        </label>
        <div className="flex items-end sm:col-span-2"><button className="btn">{T('Save details', 'তথ্য সংরক্ষণ')}</button></div>
      </form>

      {u.passwordHash && (
        <form action={changePassword} className="card grid gap-3 sm:grid-cols-2">
          <h2 className="font-semibold sm:col-span-2">{T('Change password', 'পাসওয়ার্ড বদলান')}</h2>
          <label className="text-sm sm:col-span-2">{T('Current password', 'বর্তমান পাসওয়ার্ড')}<input className="input w-full" type="password" name="current" required autoComplete="current-password" /></label>
          <label className="text-sm">{T('New password (8+ characters)', 'নতুন পাসওয়ার্ড (৮+ অক্ষর)')}<input className="input w-full" type="password" name="next" required minLength={8} autoComplete="new-password" /></label>
          <label className="text-sm">{T('Repeat new password', 'আবার নতুন পাসওয়ার্ড')}<input className="input w-full" type="password" name="repeat" required minLength={8} autoComplete="new-password" /></label>
          <div className="sm:col-span-2"><button className="btn">{T('Change password', 'পাসওয়ার্ড বদলান')}</button></div>
        </form>
      )}
    </div>
  );
}
