import { EMPLOYMENT_TYPES, empType, ymd } from './guard';

type Emp = {
  id?: string; name?: string; email?: string; phone?: string | null; employeeCode?: string | null; designation?: string | null; department?: string | null;
  employmentType?: string | null; joinedOn?: Date | null; monthlySalary?: unknown; nid?: string | null; address?: string | null; emergencyContact?: string | null; hrNotes?: string | null;
};

/** Shared add / edit form. `roles` given = add mode (offers optional login). */
export function EmployeeForm({ action, bn, e = {}, roles, departments }: { action: (fd: FormData) => Promise<void>; bn: boolean; e?: Emp; roles?: { id: string; name: string }[]; departments: string[] }) {
  const T = (en: string, b: string) => (bn ? b : en);
  const F = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => (
    <label className={`block ${wide ? 'md:col-span-2' : ''}`}><span className="label">{label}</span>{children}</label>
  );
  return (
    <form action={action} className="space-y-5">
      {e.id && <input type="hidden" name="id" value={e.id} />}
      <fieldset className="grid gap-3 md:grid-cols-4">
        <legend className="eyebrow mb-2">{T('Profile', 'প্রোফাইল')}</legend>
        <F label={T('Full name *', 'পূর্ণ নাম *')} wide><input className="input" name="name" defaultValue={e.name} required /></F>
        <F label={T('Employee ID', 'কর্মী আইডি')}><input className="input" name="employeeCode" defaultValue={e.employeeCode ?? ''} placeholder={T('auto', 'স্বয়ংক্রিয়')} /></F>
        <F label={T('Phone', 'ফোন')}><input className="input" name="phone" type="tel" defaultValue={e.phone ?? ''} placeholder="01XXXXXXXXX" /></F>
        <F label={T('Designation', 'পদবি')}><input className="input" name="designation" defaultValue={e.designation ?? ''} placeholder={T('e.g. Video editor', 'যেমন ভিডিও এডিটর')} /></F>
        <F label={T('Department', 'বিভাগ')}>
          <input className="input" name="department" list="ams-depts" defaultValue={e.department ?? ''} />
          <datalist id="ams-depts">{departments.map((d) => <option key={d} value={d} />)}</datalist>
        </F>
        <F label={T('Type', 'ধরন')}>
          <select className="input" name="employmentType" defaultValue={e.employmentType ?? 'full_time'}>{EMPLOYMENT_TYPES.map((k) => <option key={k} value={k}>{empType(k, bn)}</option>)}</select>
        </F>
        <F label={T('Joined on', 'যোগদানের তারিখ')}><input className="input" type="date" name="joinedOn" defaultValue={ymd(e.joinedOn)} /></F>
        <F label={T('Monthly salary (৳)', 'মাসিক বেতন (৳)')}><input className="input" type="number" min="0" step="0.01" name="monthlySalary" defaultValue={e.monthlySalary != null ? String(e.monthlySalary) : ''} /></F>
        <F label={T('NID', 'এনআইডি')}><input className="input" name="nid" defaultValue={e.nid ?? ''} /></F>
        <F label={T('Emergency contact', 'জরুরি যোগাযোগ')} wide><input className="input" name="emergencyContact" defaultValue={e.emergencyContact ?? ''} placeholder={T('Name, relation, phone', 'নাম, সম্পর্ক, ফোন')} /></F>
        <F label={T('Address', 'ঠিকানা')} wide><input className="input" name="address" defaultValue={e.address ?? ''} /></F>
        <label className="block md:col-span-4"><span className="label">{T('Notes', 'নোট')}</span><textarea className="input" rows={2} name="hrNotes" defaultValue={e.hrNotes ?? ''} /></label>
      </fieldset>
      {roles && (
        <fieldset className="grid gap-3 md:grid-cols-4">
          <legend className="eyebrow mb-2">{T('App login (optional)', 'অ্যাপ লগইন (ঐচ্ছিক)')}</legend>
          <F label="Email"><input className="input" name="email" type="email" autoComplete="off" /></F>
          <F label={T('Password (8+)', 'পাসওয়ার্ড (৮+)')}><input className="input" name="password" type="password" minLength={8} autoComplete="new-password" /></F>
          <F label={T('Role', 'ভূমিকা')}><select className="input" name="roleId" defaultValue=""><option value="">{T('No login', 'লগইন নেই')}</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></F>
          <p className="self-end pb-2 text-xs" style={{ color: 'var(--muted)' }}>{T('Leave blank for staff who don\u2019t use the app.', 'যারা অ্যাপ ব্যবহার করে না তাদের জন্য খালি রাখুন।')}</p>
        </fieldset>
      )}
      <button className="btn">{e.id ? T('Save changes', 'পরিবর্তন সেভ') : T('Add employee', 'কর্মী যোগ করুন')}</button>
    </form>
  );
}
