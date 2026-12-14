import { requireActor } from '@/lib/session';
import { canSeeAllPerformance, currentMonth, loadPerformance } from '@/lib/performance';
import { PrintButton } from '@/components/PrintButton';

export const dynamic = 'force-dynamic';

/** Monthly employee performance report: tasks done, on-time %, ratings, rework rate, hours. */
export default async function PerformancePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ month?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  if (actor.clientId) return <p className="card">{T('Staff only', 'শুধু স্টাফদের জন্য')}</p>;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? '') ? sp.month! : currentMonth();
  const all = canSeeAllPerformance(actor.roles);
  const rows = await loadPerformance(actor.orgId, month, all ? undefined : actor.id);
  const num = (n: number | null, digits = 0) => (n === null ? '-' : new Intl.NumberFormat(bn ? 'bn-BD' : 'en-IN', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n));
  const pct = (n: number | null) => (n === null ? '-' : `${num(n * 100)}%`);
  const tot = rows.reduce((a, r) => ({ done: a.done + r.done, onTime: a.onTime + r.onTime, reworked: a.reworked + r.reworked, hours: a.hours + r.hours }), { done: 0, onTime: 0, reworked: 0, hours: 0 });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">{T('Employee performance', 'কর্মীর পারফরম্যান্স')}</h1>
          <p className="text-sm text-slate-500">
            {all ? T('All staff', 'সব কর্মী') : T('Your numbers', 'আপনার হিসাব')} · {T('tasks verified in', 'যাচাই হওয়া টাস্ক,')} {month}
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-2 print:hidden">
          <label className="text-sm">{T('Month', 'মাস')}<input className="input" type="month" name="month" defaultValue={month} /></label>
          <button className="btn-ghost">{T('Show', 'দেখুন')}</button>
          <PrintButton label={T('Print / PDF', 'প্রিন্ট / PDF')} />
        </form>
      </div>

      {rows.length === 0 ? (
        <p className="card text-sm text-slate-500">{T('No verified tasks this month.', 'এই মাসে কোনো যাচাই হওয়া টাস্ক নেই।')}</p>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left dark:bg-slate-800">
              <tr>
                <th className="p-2">{T('Employee', 'কর্মী')}</th>
                <th className="p-2 text-right">{T('Tasks done', 'সম্পন্ন')}</th>
                <th className="p-2 text-right">{T('On time', 'সময়মতো')}</th>
                <th className="p-2 text-right">{T('Avg rating', 'গড় রেটিং')}</th>
                <th className="p-2 text-right">{T('Manager', 'ম্যানেজার')}</th>
                <th className="p-2 text-right">{T('Client', 'ক্লায়েন্ট')}</th>
                <th className="p-2 text-right">{T('Rework rate', 'রিওয়ার্ক হার')}</th>
                <th className="p-2 text-right">{T('Hours', 'ঘণ্টা')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.userId} className="border-t">
                  <td className="p-2"><div className="font-medium">{r.name}</div>{r.designation && <div className="text-xs text-slate-500">{r.designation}</div>}</td>
                  <td className="p-2 text-right">{num(r.done)}</td>
                  <td className="p-2 text-right">{pct(r.onTimeRate)}</td>
                  <td className="p-2 text-right font-semibold">{num(r.avgRating, 2)}</td>
                  <td className="p-2 text-right">{num(r.managerRating, 2)}</td>
                  <td className="p-2 text-right">{num(r.clientRating, 2)}</td>
                  <td className={`p-2 text-right ${(r.reworkRate ?? 0) > 0.3 ? 'text-red-700' : ''}`}>{pct(r.reworkRate)}</td>
                  <td className="p-2 text-right">{num(r.hours, 1)}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 1 && (
              <tfoot className="border-t font-semibold">
                <tr>
                  <td className="p-2">{T('Total', 'মোট')}</td>
                  <td className="p-2 text-right">{num(tot.done)}</td>
                  <td className="p-2 text-right">-</td>
                  <td className="p-2" colSpan={3} />
                  <td className="p-2 text-right">{pct(tot.done ? tot.reworked / tot.done : null)}</td>
                  <td className="p-2 text-right">{num(tot.hours, 1)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">
        {T(
          'On time = first submission at or before the due date (tasks without a due date are not counted). Rating = average of quality, timeliness and communication. Rework rate = share of tasks sent back at least once.',
          'সময়মতো = প্রথম জমা ডেডলাইনের মধ্যে (ডেডলাইন ছাড়া টাস্ক গোনা হয় না)। রেটিং = মান, সময়ানুবর্তিতা ও যোগাযোগের গড়। রিওয়ার্ক হার = অন্তত একবার ফেরত আসা টাস্কের অংশ।',
        )}
      </p>
    </div>
  );
}
