import type { ReportData } from '@ams/domain';

const n = (x: number | null | undefined, bn: boolean) => (x == null ? '-' : x.toLocaleString(bn ? 'bn-BD' : 'en-US'));
const delta = (x: number | null | undefined) => (x == null ? null : <span className={x >= 0 ? 'text-green-700' : 'text-red-700'}>{x >= 0 ? '▲' : '▼'} {Math.abs(x)}%</span>);

/** Read-only report body; used by studio (draft preview) and portal (published, printable). */
export function ReportView({ data, summary, clientName, bn }: { data: ReportData; summary: string; clientName: string; bn: boolean }) {
  const T = (en: string, b: string) => (bn ? b : en);
  const [y, m] = data.month.split('-').map(Number);
  const monthLabel = new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString(bn ? 'bn-BD' : 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const kpis: [string, number | null, number | null | undefined][] = [
    [T('Posts', 'পোস্ট'), data.totals.posts, data.change?.posts],
    [T('Views', 'ভিউ'), data.totals.views, data.change?.views],
    [T('Reach', 'রিচ'), data.totals.reach, undefined],
    [T('Engagement', 'এনগেজমেন্ট'), data.totals.engagement, data.change?.engagement],
  ];
  return (
    <article className="report space-y-4">
      <header>
        <p className="text-sm text-slate-500">{clientName}</p>
        <h1 className="text-2xl font-semibold">{T('Monthly report', 'মাসিক রিপোর্ট')}: {monthLabel}</h1>
      </header>
      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {kpis.map(([k, v, d]) => (
          <div key={k} className="card text-center">
            <p className="text-xs text-slate-500">{k}</p>
            <p className="text-2xl font-bold tabular-nums">{n(v, bn)}</p>
            <p className="text-xs">{delta(d)}</p>
          </div>
        ))}
      </section>
      {data.totals.engagementRate != null && <p className="text-sm">{T('Engagement rate', 'এনগেজমেন্ট রেট')}: <b>{n(data.totals.engagementRate, bn)}%</b></p>}
      {summary.trim() && (
        <section className="card">
          <h2 className="mb-1 font-semibold">{T('Summary', 'সারসংক্ষেপ')}</h2>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{summary}</p>
        </section>
      )}
      {Object.keys(data.byNetwork).length > 0 && (
        <section>
          <h2 className="mb-1 font-semibold">{T('By network', 'নেটওয়ার্ক অনুযায়ী')}</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th>{T('Network', 'নেটওয়ার্ক')}</th><th className="text-right">{T('Posts', 'পোস্ট')}</th><th className="text-right">{T('Views', 'ভিউ')}</th><th className="text-right">{T('Engagement', 'এনগেজমেন্ট')}</th></tr></thead>
            <tbody>{Object.entries(data.byNetwork).map(([k, v]) => <tr key={k} className="border-t"><td>{k}</td><td className="text-right tabular-nums">{n(v.posts, bn)}</td><td className="text-right tabular-nums">{n(v.views, bn)}</td><td className="text-right tabular-nums">{n(v.engagement, bn)}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      {data.top.length > 0 && (
        <section>
          <h2 className="mb-1 font-semibold">{T('Top posts', 'সেরা পোস্ট')}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {data.top.map((p) => (
              <li key={p.id}>
                {p.url ? <a className="text-teal-700 underline" href={p.url} target="_blank" rel="noopener noreferrer">{p.name}</a> : p.name} <span className="text-xs text-slate-500">({p.network}, {p.publishedAt.slice(0, 10)})</span>
                <span className="block text-xs text-slate-600">{n(p.views, bn)} {T('views', 'ভিউ')} · {n(p.likes, bn)} {T('likes', 'লাইক')} · {n(p.comments, bn)} {T('comments', 'কমেন্ট')} · {n(p.shares, bn)} {T('shares', 'শেয়ার')}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className="grid gap-2 md:grid-cols-2">
        <div className="card text-sm">
          <h2 className="mb-1 font-semibold">{T('Customer conversations', 'গ্রাহকের কথোপকথন')}</h2>
          <p>{T('Conversations', 'কথোপকথন')}: <b>{n(data.inbox.threads, bn)}</b></p>
          <p>{T('Replied', 'উত্তর দেওয়া হয়েছে')}: <b>{n(data.inbox.replied, bn)}</b>{data.inbox.replyRate != null && ` (${n(data.inbox.replyRate, bn)}%)`}</p>
          {data.inbox.medianFirstResponseMins != null && <p>{T('Typical first reply', 'সাধারণত প্রথম উত্তর')}: <b>{n(data.inbox.medianFirstResponseMins, bn)} {T('min', 'মিনিট')}</b></p>}
        </div>
        <div className="card text-sm">
          <h2 className="mb-1 font-semibold">{T('Production', 'প্রোডাকশন')}</h2>
          <p>{T('Delivered', 'ডেলিভারি')}: <b>{n(data.jobs.delivered, bn)}</b></p>
          <p>{T('In progress', 'চলমান')}: <b>{n(data.jobs.inProgress, bn)}</b></p>
        </div>
      </section>
    </article>
  );
}
