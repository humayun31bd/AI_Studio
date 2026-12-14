import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { HIDDEN_ROLE_KEYS } from '../../admin/guard';
import { empType, requireBiz, tk, ymd } from '../guard';
import { createEmployee, deleteEmployee, runPayroll, toggleEmployee, updateEmployee } from '../employee-actions';
import { EmployeeForm } from '../EmployeeForm';
import { RowActions } from '@/components/RowActions';
import { Tabs } from '@/components/Tabs';

export default async function EmployeesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ payroll?: string; tab?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const tab = sp.tab === 'payroll' ? 'payroll' : 'staff';
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const now = new Date();
  const thisMonth = now.toISOString().slice(0, 7);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

  const [staff, roles, monthSum, yearSum, allSum, pending, salaries] = await Promise.all([
    prisma.user.findMany({ where: { orgId: a.orgId, clientId: null, authorId: null }, include: { roles: { include: { role: true } } }, orderBy: [{ deletedAt: { sort: 'desc', nulls: 'first' } }, { name: 'asc' }] }),
    prisma.role.findMany({ where: { orgId: a.orgId, key: { notIn: HIDDEN_ROLE_KEYS } }, orderBy: { key: 'asc' } }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: { in: ['approved', 'paid'] }, date: { gte: monthStart } }, _sum: { amount: true } }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: { in: ['approved', 'paid'] }, date: { gte: yearStart } }, _sum: { amount: true } }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: { in: ['approved', 'paid'] } }, _sum: { amount: true }, _count: true }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: 'pending' }, _count: true }),
    prisma.expense.findMany({ where: { orgId: a.orgId, category: 'salary', status: { not: 'rejected' } }, select: { date: true, amount: true, status: true, employeeId: true } }),
  ]);
  const history = new Map<string, { people: Set<string>; total: number; paid: number; unpaid: number }>();
  for (const x of salaries) {
    const k = x.date.toISOString().slice(0, 7);
    const h = history.get(k) ?? { people: new Set(), total: 0, paid: 0, unpaid: 0 };
    if (x.employeeId) h.people.add(x.employeeId);
    h.total += Number(x.amount);
    if (x.status === 'paid') h.paid += Number(x.amount);
    else h.unpaid += Number(x.amount);
    history.set(k, h);
  }
  const depts = departmentsOf(staff);
  const sum = (g: { employeeId: string | null; _sum: { amount: unknown } }[], id: string) => Number(g.find((x) => x.employeeId === id)?._sum.amount ?? 0);
  const departments = depts;
  const active = staff.filter((u) => !u.deletedAt);
  const payroll = active.reduce((t, u) => t + Number(u.monthlySalary ?? 0), 0);
  const monthTotal = active.reduce((t, u) => t + sum(monthSum, u.id), 0);
  const statusLabel = { active: T('Active', 'সক্রিয়'), left: T('Left', 'চলে গেছেন') };
  const [made, skipped] = (sp.payroll ?? '').split('-');

  const rows: GridRow[] = staff.map((u) => {
    const pend = pending.find((p) => p.employeeId === u.id)?._count ?? 0;
    const role = u.roles[0]?.role;
    return {
      id: u.id,
      href: `/${locale}/business/employees/${u.id}`,
      muted: !!u.deletedAt,
      values: {
        name: u.name, code: u.employeeCode ?? '', designation: u.designation ?? '', department: u.department ?? '-', type: empType(u.employmentType ?? (u.isFreelancer ? 'freelancer' : null), bn),
        login: u.passwordHash && role ? (bn ? role.nameBn : role.nameEn) : T('No login', 'লগইন নেই'), phone: u.phone ?? '', joined: ymd(u.joinedOn),
        salary: Number(u.monthlySalary ?? 0), month: sum(monthSum, u.id), year: sum(yearSum, u.id), total: sum(allSum, u.id), status: u.deletedAt ? 'left' : 'active',
      },
      cells: {
        name: (
          <span className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold" style={{ background: 'var(--clay-soft)', color: 'var(--clay)' }}>{u.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
            <span className="leading-tight"><span className="block">{u.name}</span><span className="block text-xs font-normal" style={{ color: 'var(--muted)' }}>{[u.employeeCode, u.designation].filter(Boolean).join(' · ') || u.email.replace(/@noemail\.local$/, '')}</span></span>
          </span>
        ),
        salary: u.monthlySalary ? tk(u.monthlySalary) : '-',
        month: tk(sum(monthSum, u.id)),
        year: tk(sum(yearSum, u.id)),
        total: <span className="font-semibold">{tk(sum(allSum, u.id))}{pend > 0 && <span className="badge ml-1.5 bg-amber-100 text-amber-800" title={T('pending claims', 'অপেক্ষমাণ দাবি')}>{pend}</span>}</span>,
        status: <span className={`badge ${u.deletedAt ? '' : 'bg-green-100 text-green-800'}`}>{statusLabel[u.deletedAt ? 'left' : 'active']}</span>,
        actions: (
          <RowActions
            bn={bn}
            items={[
              { label: T('Open profile', 'প্রোফাইল দেখুন'), icon: 'user', href: `/${locale}/business/employees/${u.id}` },
              { label: T('Edit', 'এডিট'), icon: 'edit', dialogTitle: `${T('Edit', 'এডিট')}: ${u.name}`, dialog: <EmployeeForm action={updateEmployee} bn={bn} e={u} departments={departments} /> },
              { label: T('Payslip', 'পে-স্লিপ'), icon: 'payslip', href: `/${locale}/business/employees/${u.id}/payslip` },
              u.id !== a.id && (u.deletedAt
                ? { label: T('Rehire', 'পুনরায় নিয়োগ'), icon: 'undo', action: toggleEmployee, fields: { id: u.id } }
                : { label: T('Mark as left', 'চলে গেছেন চিহ্নিত করুন'), icon: 'ban', action: toggleEmployee, fields: { id: u.id }, confirm: T(`Mark ${u.name} as left? Their login will be blocked.`, `${u.name} কে চলে গেছেন চিহ্নিত করবেন? তার লগইন বন্ধ হবে।`) }),
              u.id !== a.id && { label: T('Delete', 'মুছুন'), icon: 'trash', danger: true, action: deleteEmployee, fields: { id: u.id }, confirm: T(`Delete ${u.name} permanently? Only possible if they have no expenses or tasks.`, `${u.name} কে স্থায়ীভাবে মুছবেন? কোনো খরচ বা কাজ না থাকলেই সম্ভব।`) },
            ]}
          />
        ),
      },
    };
  });

  const tabs = (
    <Tabs
      base={`/${locale}/business/employees`}
      current={tab}
      tabs={[
        { key: 'staff', label: T('Staff', 'কর্মী তালিকা'), badge: active.length },
        { key: 'payroll', label: T('Run payroll', 'বেতন চালান') },
      ]}
    />
  );

  if (tab === 'payroll') {
    const months = [...history.entries()].sort((x, y) => y[0].localeCompare(x[0]));
    return (
      <section className="space-y-4">
        {tabs}
        <h1 className="text-[26px] leading-tight">{T('Run payroll', 'বেতন চালান')}</h1>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="card"><p className="eyebrow">{T('Paid staff', 'বেতনভুক্ত কর্মী')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{active.filter((u) => Number(u.monthlySalary ?? 0) > 0).length}</p></div>
          <div className="card"><p className="eyebrow">{T('Monthly payroll', 'মাসিক বেতন মোট')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tk(payroll)}</p></div>
          <div className="card"><p className="eyebrow">{T('Unpaid salaries', 'বাকি বেতন')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tk(months.reduce((t, [, h]) => t + h.unpaid, 0))}</p></div>
        </div>
        <form action={runPayroll} className="card space-y-3">
          <div>
            <p className="font-semibold">{T('Run payroll', 'বেতন চালান')}</p>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>{T('Adds one salary expense per active employee with a salary. Anyone already paid that month, or not yet joined, is skipped.', 'বেতন থাকা প্রতিটি সক্রিয় কর্মীর জন্য একটি বেতন খরচ যোগ হবে। ঐ মাসে আগে দেওয়া বা এখনও যোগ না দেওয়া কর্মী বাদ যাবেন।')}</p>
            {sp.payroll && <p role="status" className="mt-2 text-sm font-medium" style={{ color: 'var(--accent-ink)' }}>{T(`Done: ${made} added, ${skipped} already paid.`, `সম্পন্ন: ${made} জন যোগ হয়েছে, ${skipped} জন আগেই দেওয়া।`)}</p>}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs">{T('Month', 'মাস')}<input className="input mt-1 w-auto" type="month" name="month" defaultValue={thisMonth} required /></label>
            <label className="text-xs">{T('Status', 'অবস্থা')}<select className="input mt-1 w-auto" name="status" defaultValue="paid"><option value="paid">{T('Paid', 'পরিশোধিত')}</option><option value="approved">{T('Approved (unpaid)', 'অনুমোদিত (বাকি)')}</option></select></label>
            <label className="text-xs">{T('Method', 'মাধ্যম')}<select className="input mt-1 w-auto" name="method" defaultValue="bank">{['bank', 'cash', 'bkash', 'nagad'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <button className="btn">{T('Run payroll', 'বেতন চালান')}</button>
          </div>
        </form>
        <div className="card overflow-x-auto p-0">
          <p className="px-4 pt-3 font-semibold">{T('Payroll history', 'বেতনের ইতিহাস')}</p>
          {months.length ? (
            <table className="mt-2 w-full text-sm">
              <thead><tr className="text-left text-xs" style={{ color: 'var(--muted)' }}><th className="px-4 py-2">{T('Month', 'মাস')}</th><th className="px-4 py-2 text-right">{T('Employees', 'কর্মী')}</th><th className="px-4 py-2 text-right">{T('Total', 'মোট')}</th><th className="px-4 py-2 text-right">{T('Paid', 'পরিশোধিত')}</th><th className="px-4 py-2 text-right">{T('Unpaid', 'বাকি')}</th></tr></thead>
              <tbody>
                {months.map(([m, h]) => (
                  <tr key={m} className="border-t" style={{ borderColor: 'var(--border)' }}>
                    <td className="px-4 py-2 font-medium">{m}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{h.people.size}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{tk(h.total)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-green-700">{tk(h.paid)}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${h.unpaid ? 'text-amber-700' : ''}`}>{tk(h.unpaid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-4 pb-4 pt-1 text-sm" style={{ color: 'var(--muted)' }}>{T('No payroll has been run yet.', 'এখনও কোনো বেতন চালানো হয়নি।')}</p>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
    {tabs}
    <DataGrid
      title={T('Employees', 'কর্মী')}
      bn={bn}
      exportName="employees"
      filterLabels={{ status: statusLabel }}
      toolbar={<span className="badge">{active.length} {T('active', 'সক্রিয়')}</span>}
      addLabel={T('Add employee', 'নতুন কর্মী')}
      addForm={<EmployeeForm action={createEmployee} bn={bn} departments={departments} roles={roles.map((r) => ({ id: r.id, name: bn ? r.nameBn : r.nameEn }))} />}
      columns={[
        { key: 'name', label: T('Employee', 'কর্মী') },
        { key: 'department', label: T('Department', 'বিভাগ'), filter: true, hideSm: true },
        { key: 'type', label: T('Type', 'ধরন'), filter: true, hideSm: true },
        { key: 'login', label: T('App access', 'অ্যাপ অ্যাক্সেস'), filter: true, hideSm: true },
        { key: 'joined', label: T('Joined', 'যোগদান'), hideSm: true },
        { key: 'salary', label: T('Salary / mo', 'মাসিক বেতন'), align: 'right' },
        { key: 'month', label: T('This month', 'এ মাসে খরচ'), align: 'right' },
        { key: 'year', label: T('This year', 'এ বছরে'), align: 'right', hideSm: true },
        { key: 'total', label: T('All-time cost', 'মোট খরচ'), align: 'right' },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
        { key: 'actions', label: '', actions: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'name', dir: 'asc' }}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="card"><p className="eyebrow">{T('Active staff', 'সক্রিয় কর্মী')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{active.length}</p></div>
        <div className="card"><p className="eyebrow">{T('Monthly payroll', 'মাসিক বেতন মোট')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tk(payroll)}</p></div>
        <div className="card"><p className="eyebrow">{T('Staff cost this month', 'এ মাসে কর্মী খরচ')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tk(monthTotal)}</p></div>
      </div>
    </DataGrid>
    </div>
  );
}

function departmentsOf(staff: { department: string | null }[]) {
  return [...new Set(staff.map((u) => u.department).filter(Boolean) as string[])].sort();
}
