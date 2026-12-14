import { payslip } from '@/lib/expenses';
import { PrintButton } from '@/components/PrintButton';
import { catName, empType, tk, ymd } from '@/app/[locale]/business/guard';

/** Printable monthly payslip / statement: earnings + reimbursed claims, paid vs still owed. */
export async function Payslip({ orgId, employeeId, month, bn, orgName }: { orgId: string; employeeId: string; month: string; bn: boolean; orgName: string }) {
  const T = (en: string, b: string) => (bn ? b : en);
  const p = await payslip(orgId, employeeId, month);
  const u = p.user;
  const Row = ({ r }: { r: (typeof p.earnings)[number] }) => (
    <tr className="border-t">
      <td className="py-1.5">{ymd(r.date)}</td>
      <td className="py-1.5">{catName(r.category, bn)}</td>
      <td className="py-1.5">{r.description}{r.ref ? ` · ${r.ref}` : ''}</td>
      <td className="py-1.5">{r.status === 'paid' ? T('Paid', 'পরিশোধিত') : T('Owed', 'বাকি')}{r.method ? ` · ${r.method}` : ''}</td>
      <td className="py-1.5 text-right tabular-nums">{tk(r.amount)}</td>
    </tr>
  );
  const Section = ({ title, rows, total }: { title: string; rows: typeof p.earnings; total: number }) => (
    <section>
      <h2 className="mb-1 font-semibold">{title}</h2>
      {rows.length ? (
        <table className="w-full text-sm">
          <tbody>{rows.map((r) => <Row key={r.id} r={r} />)}</tbody>
          <tfoot><tr className="border-t font-semibold"><td colSpan={4} className="py-1.5">{T('Subtotal', 'উপমোট')}</td><td className="py-1.5 text-right tabular-nums">{tk(total)}</td></tr></tfoot>
        </table>
      ) : <p className="text-sm" style={{ color: 'var(--muted)' }}>-</p>}
    </section>
  );
  return (
    <article className="card mx-auto max-w-3xl space-y-5 print:border-0 print:shadow-none">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <p className="eyebrow">{orgName}</p>
          <h1 className="text-2xl font-semibold">{T('Payslip', 'পে-স্লিপ')} · {month}</h1>
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">{u.name}</p>
          <p style={{ color: 'var(--muted)' }}>{[u.employeeCode, u.designation, u.department, empType(u.employmentType, bn)].filter(Boolean).join(' · ')}</p>
          {u.monthlySalary && <p>{T('Monthly salary', 'মাসিক বেতন')}: {tk(u.monthlySalary)}</p>}
        </div>
      </header>
      <Section title={T('Earnings', 'আয়')} rows={p.earnings} total={p.earningsTotal} />
      <Section title={T('Reimbursed expenses', 'খরচ ফেরত')} rows={p.reimb} total={p.reimbTotal} />
      <div className="grid gap-2 border-t pt-3 sm:grid-cols-3">
        <div><p className="eyebrow">{T('Total', 'মোট')}</p><p className="text-xl font-semibold tabular-nums">{tk(p.total)}</p></div>
        <div><p className="eyebrow">{T('Paid', 'পরিশোধিত')}</p><p className="text-xl font-semibold tabular-nums text-green-700">{tk(p.paid)}</p></div>
        <div><p className="eyebrow">{T('Still owed', 'বাকি')}</p><p className="text-xl font-semibold tabular-nums" style={p.unpaid ? { color: 'var(--clay)' } : undefined}>{tk(p.unpaid)}</p></div>
      </div>
      <p className="text-xs" style={{ color: 'var(--muted)' }}>{T('Pending and rejected claims are not included.', 'অপেক্ষমাণ ও বাতিল দাবি এখানে নেই।')}</p>
      <div className="flex flex-wrap items-end gap-2 print:hidden">
        <form className="flex items-end gap-2">
          <input className="input w-auto" type="month" name="month" defaultValue={month} aria-label={T('Month', 'মাস')} />
          <button className="btn-ghost">{T('Show', 'দেখুন')}</button>
        </form>
        <PrintButton label={T('Print / PDF', 'প্রিন্ট / PDF')} />
      </div>
    </article>
  );
}
