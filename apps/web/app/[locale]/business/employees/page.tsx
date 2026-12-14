import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { HIDDEN_ROLE_KEYS } from '../../admin/guard';
import { empType, requireBiz, tk, ymd } from '../guard';
import { createEmployee, runPayroll } from '../employee-actions';
import { EmployeeForm } from '../EmployeeForm';

export default async function EmployeesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ payroll?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const now = new Date();
  const thisMonth = now.toISOString().slice(0, 7);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

  const [staff, roles, monthSum, yearSum, allSum, pending] = await Promise.all([
    prisma.user.findMany({ where: { orgId: a.orgId, clientId: null, authorId: null }, include: { roles: { include: { role: true } } }, orderBy: [{ deletedAt: { sort: 'desc', nulls: 'first' } }, { name: 'asc' }] }),
    prisma.role.findMany({ where: { orgId: a.orgId, key: { notIn: HIDDEN_ROLE_KEYS } }, orderBy: { key: 'asc' } }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: { in: ['approved', 'paid'] }, date: { gte: monthStart } }, _sum: { amount: true } }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: { in: ['approved', 'paid'] }, date: { gte: yearStart } }, _sum: { amount: true } }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: { in: ['approved', 'paid'] } }, _sum: { amount: true }, _count: true }),
    prisma.expense.groupBy({ by: ['employeeId'], where: { orgId: a.orgId, employeeId: { not: null }, status: 'pending' }, _count: true }),
  ]);
  const sum = (g: { employeeId: string | null; _sum: { amount: unknown } }[], id: string) => Number(g.find((x) => x.employeeId === id)?._sum.amount ?? 0);
  const departments = [...new Set(staff.map((u) => u.department).filter(Boolean) as string[])].sort();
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
      },
    };
  });

  return (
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
      ]}
      rows={rows}
      defaultSort={{ key: 'name', dir: 'asc' }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card"><p className="eyebrow">{T('Active staff', 'সক্রিয় কর্মী')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{active.length}</p></div>
        <div className="card"><p className="eyebrow">{T('Monthly payroll', 'মাসিক বেতন মোট')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tk(payroll)}</p></div>
        <div className="card"><p className="eyebrow">{T('Staff cost this month', 'এ মাসে কর্মী খরচ')}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{tk(monthTotal)}</p></div>
      </div>
      <form action={runPayroll} className="card flex flex-wrap items-end gap-2">
        <div className="mr-auto">
          <p className="font-semibold">{T('Run payroll', 'বেতন চালান')}</p>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>{T('Adds one salary expense per active employee with a salary. Anyone already paid that month is skipped.', 'বেতন থাকা প্রতিটি সক্রিয় কর্মীর জন্য একটি বেতন খরচ যোগ হবে। ঐ মাসে আগে দেওয়া থাকলে বাদ যাবে।')}</p>
          {sp.payroll && <p role="status" className="mt-1 text-sm" style={{ color: 'var(--accent-ink)' }}>{T(`Done: ${made} added, ${skipped} already paid.`, `সম্পন্ন: ${made} জন যোগ হয়েছে, ${skipped} জন আগেই দেওয়া।`)}</p>}
        </div>
        <input className="input w-auto" type="month" name="month" defaultValue={thisMonth} aria-label={T('Month', 'মাস')} required />
        <select className="input w-auto" name="status" defaultValue="paid" aria-label={T('Status', 'অবস্থা')}><option value="paid">{T('Paid', 'পরিশোধিত')}</option><option value="approved">{T('Approved (unpaid)', 'অনুমোদিত (বাকি)')}</option></select>
        <select className="input w-auto" name="method" defaultValue="bank" aria-label={T('Method', 'মাধ্যম')}>{['bank', 'cash', 'bkash', 'nagad'].map((x) => <option key={x}>{x}</option>)}</select>
        <button className="btn">{T('Run', 'চালান')}</button>
      </form>
    </DataGrid>
  );
}
