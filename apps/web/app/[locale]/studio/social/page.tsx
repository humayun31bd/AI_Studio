import Link from 'next/link';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { CalendarGrid, type CalPost } from '@/components/social/CalendarGrid';
import { STATUS_COLOR, STATUS_LABEL, statusText, dhakaDay, dhakaTime, toDhaka } from '@/components/social/ui';
import { moveAction } from './actions';

export const dynamic = 'force-dynamic';

const MOVABLE = ['draft', 'in_review', 'client_review', 'changes_requested', 'approved', 'scheduled'];

/** Content calendar: month (Saturday-first), per-client or all clients, drag to reschedule. */
export default async function SocialCalendar({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ m?: string; client?: string; status?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const now = toDhaka(new Date());
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? '') ? sp.m! : now.toISOString().slice(0, 7);
  const [y, mo] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, mo - 1, 1));
  const startOffset = (first.getUTCDay() + 1) % 7; // Saturday = 0
  const gridStart = new Date(first.getTime() - startOffset * 86_400_000);
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart.getTime() + i * 86_400_000);
    return { iso: d.toISOString().slice(0, 10), inMonth: d.getUTCMonth() === mo - 1 };
  });
  const from = new Date(`${days[0]!.iso}T00:00:00+06:00`);
  const to = new Date(new Date(`${days[41]!.iso}T00:00:00+06:00`).getTime() + 86_400_000);
  const clients = await prisma.client.findMany({ where: { orgId: actor.orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } });
  const where = { orgId: actor.orgId, ...(sp.client ? { clientId: sp.client } : {}), ...(sp.status ? { status: sp.status } : {}) };
  const [posts, unscheduled, attention] = await Promise.all([
    prisma.socialPost.findMany({ where: { ...where, scheduledAt: { gte: from, lt: to } }, include: { publications: { include: { channelAccount: { select: { provider: true } } } } }, orderBy: { scheduledAt: 'asc' } }),
    prisma.socialPost.findMany({ where: { ...where, scheduledAt: null }, orderBy: { updatedAt: 'desc' }, take: 20 }),
    prisma.socialPost.findMany({ where: { orgId: actor.orgId, status: { in: ['in_review', 'changes_requested', 'failed', 'partially_published'] } }, orderBy: { updatedAt: 'desc' }, take: 20 }),
  ]);
  const cname = (id: string) => {
    const c = clients.find((x) => x.id === id);
    return c ? (bn ? c.nameBn : c.nameEn) : '-';
  };
  const cal: CalPost[] = posts.map((p) => ({
    id: p.id,
    name: p.name,
    time: dhakaTime(p.scheduledAt!),
    day: dhakaDay(p.scheduledAt!),
    status: p.status,
    statusText: statusText(p.status, locale),
    statusClass: STATUS_COLOR[p.status] ?? '',
    nets: [...new Set(p.publications.map((x) => x.channelAccount.provider))],
    client: cname(p.clientId),
    movable: MOVABLE.includes(p.status),
  }));
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, mo - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  };
  const q = (m: string) => `?m=${m}${sp.client ? `&client=${sp.client}` : ''}${sp.status ? `&status=${sp.status}` : ''}`;
  const monthName = first.toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const weekdays = bn ? ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র'] : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link className="btn-ghost" href={q(shift(-1))} aria-label="previous month">‹</Link>
        <h1 className="text-xl font-semibold">{monthName}</h1>
        <Link className="btn-ghost" href={q(shift(1))} aria-label="next month">›</Link>
        <form className="grid w-full grid-cols-[1fr_1fr_auto] gap-2 md:ml-auto md:flex md:w-auto">
          <input type="hidden" name="m" value={month} />
          <select className="input min-w-0" name="client" defaultValue={sp.client ?? ''} aria-label={bn ? 'ক্লায়েন্ট' : 'Client'}>
            <option value="">{bn ? 'সব ক্লায়েন্ট' : 'All clients'}</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}
          </select>
          <select className="input min-w-0" name="status" defaultValue={sp.status ?? ''} aria-label={bn ? 'অবস্থা' : 'Status'}>
            <option value="">{bn ? 'সব অবস্থা' : 'All statuses'}</option>
            {Object.keys(STATUS_LABEL).map((s) => <option key={s} value={s}>{statusText(s, locale)}</option>)}
          </select>
          <button className="btn-ghost">OK</button>
        </form>
      </div>
      <p className="hidden text-xs text-slate-500 md:block">{bn ? 'পোস্ট টেনে অন্য দিনে সরান; সময় একই থাকে। সময় বাংলাদেশ (UTC+6)।' : 'Drag a post to another day; the time stays the same. Times are Bangladesh time (UTC+6).'}</p>
      <div className="hidden md:block">
        <CalendarGrid locale={locale} days={days} posts={cal} today={dhakaDay(new Date())} weekdays={weekdays} move={moveAction.bind(null, locale)} />
      </div>
      {/* phones: agenda list instead of a cramped 7-column grid */}
      <section className="space-y-3 md:hidden" aria-label={bn ? 'এজেন্ডা' : 'Agenda'}>
        {(() => {
          const inMonth = cal.filter((p) => p.day.startsWith(month));
          if (!inMonth.length) return <p className="card text-sm text-slate-500">{bn ? 'এই মাসে কোনো পোস্ট নেই' : 'No posts this month'}</p>;
          const byDay = new Map<string, CalPost[]>();
          for (const p of inMonth) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p]);
          const today = dhakaDay(new Date());
          return [...byDay].map(([d, list]) => (
            <div key={d}>
              <h2 className={`mb-1 text-xs font-semibold uppercase tracking-wide ${d === today ? 'text-teal-700' : 'text-slate-500'}`}>
                {new Date(d + 'T00:00:00Z').toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}{d === today ? (bn ? ' · আজ' : ' · today') : ''}
              </h2>
              <ul className="space-y-2">
                {list.map((p) => (
                  <li key={p.id}>
                    <Link href={`/${locale}/studio/social/${p.id}`} className="card flex items-center gap-3 p-3 no-underline">
                      <span className="w-12 shrink-0 text-sm font-semibold tabular-nums">{p.time}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="block truncate text-xs text-slate-500">{p.client}{p.nets.length ? ` · ${p.nets.join(', ')}` : ''}</span>
                      </span>
                      <span className={`badge shrink-0 ${p.statusClass}`}>{p.statusText}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ));
        })()}
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        <section className="card" aria-labelledby="attn">
          <h2 id="attn" className="mb-2 font-semibold">{bn ? 'মনোযোগ দরকার' : 'Needs attention'}</h2>
          {attention.length === 0 ? <p className="text-sm text-slate-500">{bn ? 'কিছু নেই' : 'Nothing here'}</p> : (
            <ul className="space-y-1 text-sm">
              {attention.map((p) => (
                <li key={p.id}><Link className="hover:underline" href={`/${locale}/studio/social/${p.id}`}><span className={`badge mr-1 ${STATUS_COLOR[p.status]}`}>{statusText(p.status, locale)}</span>{p.name} · {cname(p.clientId)}</Link></li>
              ))}
            </ul>
          )}
        </section>
        <section className="card" aria-labelledby="unsched">
          <h2 id="unsched" className="mb-2 font-semibold">{bn ? 'তারিখ নেই' : 'No date yet'}</h2>
          {unscheduled.length === 0 ? <p className="text-sm text-slate-500">{bn ? 'কিছু নেই' : 'Nothing here'}</p> : (
            <ul className="space-y-1 text-sm">
              {unscheduled.map((p) => (
                <li key={p.id}><Link className="hover:underline" href={`/${locale}/studio/social/${p.id}`}><span className={`badge mr-1 ${STATUS_COLOR[p.status]}`}>{statusText(p.status, locale)}</span>{p.name} · {cname(p.clientId)}</Link></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
