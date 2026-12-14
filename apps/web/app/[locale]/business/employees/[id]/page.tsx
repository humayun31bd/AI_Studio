import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { EXPENSE_CATEGORIES, PAY_METHODS, catName, empType, requireBiz, tk, ymd } from '../../guard';
import { addExpense, deleteExpense, editExpense, payAllApproved, removeReceipt, reviewExpense } from '../../actions';
import { EditExpense, Receipts, ReviewButtons } from '@/components/business/ExpenseControls';
import { toggleEmployee, updateEmployee } from '../../employee-actions';
import { EmployeeForm } from '../../EmployeeForm';

/** One employee: profile, cost summary (month / year / all-time, by category, last 12 months) and their expense ledger. */
export default async function EmployeePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const u = await prisma.user.findFirst({ where: { id, orgId: a.orgId, clientId: null, authorId: null }, include: { roles: { include: { role: true } } } });
  if (!u) notFound();
  const [list, depts] = await Promise.all([
    prisma.expense.findMany({ where: { orgId: a.orgId, employeeId: id }, include: { order: { select: { no: true } } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 3000 }),
    prisma.user.findMany({ where: { orgId: a.orgId, department: { not: null } }, select: { department: true }, distinct: ['department'] }),
  ]);
  const now = new Date();
  const ym = now.toISOString().slice(0, 7), yy = ym.slice(0, 4);
  const counted = list.filter((r) => r.status === 'approved' || r.status === 'paid');
  const total = (f: (d: string) => boolean) => counted.filter((r) => f(ymd(r.date))).reduce((t, r) => t + Number(r.amount), 0);
  const month = total((d) => d.startsWith(ym)), year = total((d) => d.startsWith(yy)), all = total(() => true);
  const pendingAmt = list.filter((r) => r.status === 'pending').reduce((t, r) => t + Number(r.amount), 0);
  const unpaid = list.filter((r) => r.status === 'approved').reduce((t, r) => t + Number(r.amount), 0);

  const byCat = new Map<string, number>();
  for (const r of counted) byCat.set(r.category, (byCat.get(r.category) ?? 0) + Number(r.amount));
  const cats = [...byCat].sort((x, y) => y[1] - x[1]);
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7));
  const perMonth = months.map((m) => total((d) => d.startsWith(m)));
  const peak = Math.max(1, ...perMonth);

  const statusLabel: Record<string, string> = { pending: T('pending', 'অপেক্ষমাণ'), approved: T('approved', 'অনুমোদিত'), paid: T('paid', 'পরিশোধিত'), rejected: T('rejected', 'বাতিল') };
  const role = u.roles[0]?.role;
  const rows: GridRow[] = list.map((r) => ({
    id: r.id,
    muted: r.status === 'rejected',
    values: { date: ymd(r.date), month: ymd(r.date).slice(0, 7), category: catName(r.category, bn), description: `${r.description}${r.ref ? ` · ${r.ref}` : ''}`, method: r.method ?? '', order: r.order?.no ?? '', amount: Number(r.amount), status: r.status },
    cells: {
      date: <span className="whitespace-nowrap">{ymd(r.date)}</span>,
      description: (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{r.description}{r.ref ? <span className="text-xs" style={{ color: 'var(--muted)' }}> · {r.ref}</span> : null}</span>
          <Receipts e={r} remove={removeReceipt} bn={bn} />
          {r.note && <span className="block w-full text-xs text-red-700">{r.note}</span>}
        </span>
      ),
      amount: <span className="font-medium">{tk(r.amount)}</span>,
      status: <span className={`badge ${r.status === 'pending' ? 'bg-amber-100 text-amber-800' : r.status === 'paid' ? 'bg-green-100 text-green-800' : ''}`}>{statusLabel[r.status] ?? r.status}</span>,
      act: (
        <div className="flex items-center gap-1">
          <EditExpense e={r} action={editExpense} bn={bn} />
          <ReviewButtons e={r} review={reviewExpense} del={deleteExpense} bn={bn} />
        </div>
      ),
    },
  }));

  const Kpi = ({ label, v, tone }: { label: string; v: number; tone?: string }) => (
    <div className="card"><p className="eyebrow">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums" style={tone ? { color: tone } : undefined}>{tk(v)}</p></div>
  );

  return (
    <div className="space-y-6">
      <Link href={`/${locale}/business/employees`} className="text-sm no-underline" style={{ color: 'var(--muted)' }}>← {T('All employees', 'সব কর্মী')}</Link>

      <header className="flex flex-wrap items-center gap-4">
        <span className="grid h-14 w-14 place-items-center rounded-full text-lg font-semibold" style={{ background: 'var(--clay-soft)', color: 'var(--clay)' }}>{u.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div className="mr-auto">
          <h1 className="text-[28px] leading-tight">{u.name}</h1>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            {[u.employeeCode, u.designation, u.department, empType(u.employmentType, bn), u.joinedOn && `${T('since', 'যোগদান')} ${ymd(u.joinedOn)}`].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-1 flex flex-wrap gap-1.5">
            <span className={`badge ${u.deletedAt ? '' : 'bg-green-100 text-green-800'}`}>{u.deletedAt ? T('Left', 'চলে গেছেন') : T('Active', 'সক্রিয়')}</span>
            <span className="badge">{u.passwordHash && role ? `${T('Login', 'লগইন')}: ${bn ? role.nameBn : role.nameEn}` : T('No app login', 'অ্যাপ লগইন নেই')}</span>
            {u.phone && <a className="badge no-underline" href={`tel:${u.phone}`}>{u.phone}</a>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="btn-ghost no-underline" href={`/${locale}/business/employees/${u.id}/payslip?month=${ym}`}>{T('Payslip', 'পে-স্লিপ')}</Link>
          {unpaid > 0 && (
            <form action={payAllApproved}>
              <input type="hidden" name="employeeId" value={u.id} />
              <button className="btn">{T(`Pay all approved (${tk(unpaid)})`, `সব অনুমোদিত পরিশোধ (${tk(unpaid)})`)}</button>
            </form>
          )}
          <form action={toggleEmployee}>
            <input type="hidden" name="id" value={u.id} />
            <button className="btn-ghost" disabled={u.id === a.id}>{u.deletedAt ? T('Rehire', 'আবার যোগ করুন') : T('Mark as left', 'চলে গেছেন চিহ্নিত')}</button>
          </form>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label={T('Salary / mo', 'মাসিক বেতন')} v={Number(u.monthlySalary ?? 0)} />
        <Kpi label={T('This month', 'এ মাসে')} v={month} />
        <Kpi label={T('This year', 'এ বছরে')} v={year} />
        <Kpi label={T('All-time', 'সর্বমোট')} v={all} />
        <Kpi label={T('Approved, unpaid', 'অনুমোদিত, বাকি')} v={unpaid} tone={unpaid ? 'var(--clay)' : undefined} />
        <Kpi label={T('Pending claims', 'অপেক্ষমাণ দাবি')} v={pendingAmt} tone={pendingAmt ? 'var(--clay)' : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <section className="card">
          <h2 className="mb-3 font-semibold">{T('Last 12 months', 'গত ১২ মাস')}</h2>
          <div className="flex h-36 items-end gap-1.5" role="img" aria-label={T('Monthly cost chart', 'মাসিক খরচের চার্ট')}>
            {months.map((m, i) => (
              <div key={m} className="flex flex-1 flex-col items-center gap-1" title={`${m}: ${tk(perMonth[i])}`}>
                <div className="w-full rounded-t" style={{ height: `${Math.max(2, (perMonth[i]! / peak) * 100)}%`, background: m === ym ? 'var(--accent)' : 'color-mix(in oklab, var(--accent) 35%, var(--surface-3))' }} />
                <span className="text-[10px] tabular-nums" style={{ color: 'var(--faint)' }}>{m.slice(5)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <h2 className="mb-3 font-semibold">{T('By category', 'ক্যাটাগরি অনুযায়ী')}</h2>
          {cats.length ? (
            <ul className="space-y-2 text-sm">
              {cats.map(([k, v]) => (
                <li key={k}>
                  <div className="flex justify-between"><span>{catName(k, bn)}</span><span className="tabular-nums">{tk(v)}</span></div>
                  <div className="mt-1 h-1.5 rounded-full" style={{ background: 'var(--surface-3)' }}><div className="h-full rounded-full" style={{ width: `${(v / all) * 100}%`, background: 'var(--accent)' }} /></div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm" style={{ color: 'var(--muted)' }}>{T('No costs yet.', 'এখনো কোনো খরচ নেই।')}</p>}
        </section>
      </div>

      <DataGrid
        title={T('Expenses', 'খরচ')}
        bn={bn}
        exportName={`employee-${u.employeeCode ?? u.id.slice(0, 8)}-expenses`}
        filterLabels={{ status: statusLabel }}
        addLabel={T('Add expense', 'নতুন খরচ')}
        addForm={
          <form action={addExpense} className="grid gap-2 md:grid-cols-4">
            <input type="hidden" name="employeeId" value={u.id} />
            <input className="input" type="date" name="date" defaultValue={ymd(new Date())} />
            <select className="input" name="category" defaultValue="salary">{EXPENSE_CATEGORIES.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
            <input className="input md:col-span-2" name="description" placeholder={T('Description', 'বিবরণ')} required />
            <input className="input" name="amount" type="number" step="0.01" min="0.01" placeholder="৳" defaultValue={u.monthlySalary ? String(u.monthlySalary) : ''} required />
            <select className="input" name="method">{PAY_METHODS.map((x) => <option key={x}>{x}</option>)}</select>
            <select className="input" name="status" defaultValue="paid">{['paid', 'approved', 'pending'].map((x) => <option key={x} value={x}>{statusLabel[x]}</option>)}</select>
            <label className="text-xs md:col-span-3">{T('Receipts (image/PDF)', 'রসিদ (ছবি/PDF)')}<input className="input" type="file" name="receipts" accept="image/*,application/pdf" multiple /></label>
            <button className="btn">{T('Add', 'যোগ করুন')}</button>
          </form>
        }
        columns={[
          { key: 'date', label: T('Date', 'তারিখ') },
          { key: 'month', label: T('Month', 'মাস'), filter: true, hideSm: true },
          { key: 'category', label: T('Category', 'ক্যাটাগরি'), filter: true },
          { key: 'description', label: T('Description', 'বিবরণ') },
          { key: 'method', label: T('Method', 'মাধ্যম'), filter: true, hideSm: true },
          { key: 'order', label: T('Order', 'অর্ডার'), hideSm: true },
          { key: 'amount', label: T('Amount', 'টাকা'), align: 'right' },
          { key: 'status', label: T('Status', 'অবস্থা'), filter: true },
          { key: 'act', label: '', actions: true },
        ]}
        rows={rows}
        defaultSort={{ key: 'date', dir: 'desc' }}
      />

      <details className="card">
        <summary className="cursor-pointer font-semibold">{T('Edit profile', 'প্রোফাইল সম্পাদনা')}</summary>
        <div className="mt-4"><EmployeeForm action={updateEmployee} bn={bn} e={u} departments={depts.map((d) => d.department!).sort()} /></div>
      </details>
    </div>
  );
}
