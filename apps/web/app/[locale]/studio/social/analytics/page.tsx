import Link from 'next/link';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { NET_COLOR, NET_LABEL, dhakaInput } from '@/components/social/ui';

export const dynamic = 'force-dynamic';

const fmt = (n: number) => new Intl.NumberFormat('en-IN').format(n);

/** Analytics: latest snapshot per published target, totals per account, top posts, by period/client. */
export default async function SocialAnalytics({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ client?: string; days?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const days = [7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const since = new Date(Date.now() - days * 86_400_000);
  const clients = await prisma.client.findMany({ where: { orgId: actor.orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } });
  const pubs = await prisma.publication.findMany({
    where: { orgId: actor.orgId, status: 'published', publishedAt: { gte: since }, ...(sp.client ? { post: { clientId: sp.client } } : {}) },
    include: { channelAccount: true, post: { select: { id: true, name: true, clientId: true } }, metrics: { orderBy: { date: 'desc' }, take: 1 } },
    orderBy: { publishedAt: 'desc' },
  });
  const rows = pubs.map((p) => {
    const m = p.metrics[0];
    const views = m ? m.views || m.reach : 0;
    const eng = m ? m.likes + m.comments + m.shares + m.saves : 0;
    return { p, m, views, eng, rate: views ? eng / views : 0 };
  });
  const total = rows.reduce((a, r) => ({ views: a.views + r.views, eng: a.eng + r.eng, reach: a.reach + (r.m?.reach ?? 0), clicks: a.clicks + (r.m?.clicks ?? 0) }), { views: 0, eng: 0, reach: 0, clicks: 0 });
  const byAcc = new Map<string, { name: string; provider: string; posts: number; views: number; eng: number }>();
  for (const r of rows) {
    const k = r.p.channelAccountId;
    const cur = byAcc.get(k) ?? { name: r.p.channelAccount.name, provider: r.p.channelAccount.provider, posts: 0, views: 0, eng: 0 };
    cur.posts++;
    cur.views += r.views;
    cur.eng += r.eng;
    byAcc.set(k, cur);
  }
  const qrs = await prisma.qrCode.count({ where: { orgId: actor.orgId } }).catch(() => 0);
  const cards = [
    [T('Published posts', 'প্রকাশিত পোস্ট'), fmt(rows.length)],
    [T('Views / impressions', 'ভিউ'), fmt(total.views)],
    [T('Reach', 'রিচ'), fmt(total.reach)],
    [T('Engagements', 'এনগেজমেন্ট'), fmt(total.eng)],
    [T('Engagement rate', 'এনগেজমেন্ট রেট'), total.views ? `${((total.eng / total.views) * 100).toFixed(2)}%` : '-'],
    [T('Link clicks', 'লিংক ক্লিক'), fmt(total.clicks)],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{T('Analytics', 'অ্যানালিটিক্স')}</h1>
        <form className="ml-auto flex flex-wrap gap-2">
          <select className="input" name="client" defaultValue={sp.client ?? ''} aria-label={T('Client', 'ক্লায়েন্ট')}>
            <option value="">{T('All clients', 'সব ক্লায়েন্ট')}</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}
          </select>
          <select className="input" name="days" defaultValue={String(days)} aria-label={T('Period', 'সময়কাল')}>
            {[7, 30, 90].map((d) => <option key={d} value={d}>{T(`Last ${d} days`, `গত ${d} দিন`)}</option>)}
          </select>
          <button className="btn-ghost">OK</button>
        </form>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {cards.map(([k, v]) => <div key={k} className="card"><div className="text-xs text-slate-500">{k}</div><div className="text-xl font-semibold tabular-nums">{v}</div></div>)}
      </div>

      <section className="card">
        <h2 className="mb-2 font-semibold">{T('By account', 'অ্যাকাউন্ট অনুযায়ী')}</h2>
        {byAcc.size === 0 ? <p className="text-sm text-slate-500">{T('No published posts in this period.', 'এই সময়ে কোনো প্রকাশিত পোস্ট নেই।')}</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th>{T('Account', 'অ্যাকাউন্ট')}</th><th className="text-right">{T('Posts', 'পোস্ট')}</th><th className="text-right">{T('Views', 'ভিউ')}</th><th className="text-right">{T('Engagements', 'এনগেজমেন্ট')}</th><th className="text-right">{T('Rate', 'রেট')}</th></tr></thead>
            <tbody>
              {[...byAcc.values()].sort((a, b) => b.views - a.views).map((a) => (
                <tr key={a.name + a.provider} className="border-t">
                  <td><span className={`badge mr-1 ${NET_COLOR[a.provider]}`}>{NET_LABEL[a.provider]}</span>{a.name}</td>
                  <td className="text-right tabular-nums">{a.posts}</td>
                  <td className="text-right tabular-nums">{fmt(a.views)}</td>
                  <td className="text-right tabular-nums">{fmt(a.eng)}</td>
                  <td className="text-right tabular-nums">{a.views ? `${((a.eng / a.views) * 100).toFixed(2)}%` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">{T('Posts (best first)', 'পোস্ট (সেরা আগে)')}</h2>
        {rows.length === 0 ? <p className="text-sm text-slate-500">{T('Nothing yet. Metrics are pulled every few hours after publishing.', 'এখনও কিছু নেই। প্রকাশের পর কয়েক ঘণ্টা পরপর মেট্রিক আসে।')}</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th>{T('Post', 'পোস্ট')}</th><th>{T('Published', 'প্রকাশ')}</th><th className="text-right">👁</th><th className="text-right">❤</th><th className="text-right">💬</th><th className="text-right">↗</th><th className="text-right">{T('Rate', 'রেট')}</th></tr></thead>
            <tbody>
              {[...rows].sort((a, b) => b.eng - a.eng).slice(0, 50).map((r) => (
                <tr key={r.p.id} className="border-t">
                  <td><span className={`badge mr-1 ${NET_COLOR[r.p.channelAccount.provider]}`}>{NET_LABEL[r.p.channelAccount.provider]}</span><Link className="hover:underline" href={`/${locale}/studio/social/${r.p.post?.id}`}>{r.p.post?.name}</Link></td>
                  <td className="text-xs">{r.p.publishedAt ? dhakaInput(r.p.publishedAt).replace('T', ' ') : ''}</td>
                  <td className="text-right tabular-nums">{fmt(r.views)}</td>
                  <td className="text-right tabular-nums">{fmt(r.m?.likes ?? 0)}</td>
                  <td className="text-right tabular-nums">{fmt(r.m?.comments ?? 0)}</td>
                  <td className="text-right tabular-nums">{fmt(r.m?.shares ?? 0)}</td>
                  <td className="text-right tabular-nums">{r.views ? `${(r.rate * 100).toFixed(2)}%` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-xs text-slate-500">{T(`Metrics refresh every 3-6 hours for 30 days after publishing. QR codes tracked: ${qrs}.`, `প্রকাশের পর ৩০ দিন ৩-৬ ঘণ্টা পরপর মেট্রিক হালনাগাদ হয়। QR কোড: ${qrs}।`)}</p>
      </section>
    </div>
  );
}
