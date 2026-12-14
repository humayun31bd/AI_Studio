import { requireActor } from '@/lib/session';
import { listShortLinks } from '@/lib/links';
import { createLinkAction, deleteLinkAction } from './actions';

export const dynamic = 'force-dynamic';

/** Short links + QR codes: create, scan/click counts, download QR as PNG/SVG. Staff only. */
export default async function LinksPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ error?: string }> }) {
  const { locale } = await params;
  const { error } = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  if (actor.clientId) return <p className="card">{T('Staff only', 'শুধু স্টাফদের জন্য')}</p>;
  const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
  const links = await listShortLinks(actor.orgId);
  const fmt = (n: number) => new Intl.NumberFormat(bn ? 'bn-BD' : 'en-IN').format(n);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{T('Short links & QR codes', 'শর্ট লিংক ও QR কোড')}</h1>
      {error && <p role="alert" className="card border-red-300 text-red-700">{error}</p>}

      <form action={createLinkAction.bind(null, locale)} className="card grid gap-2 md:grid-cols-3">
        <label className="md:col-span-3 text-sm">
          {T('Target URL', 'গন্তব্য URL')} *
          <input className="input w-full" name="targetUrl" type="url" required placeholder="https://" />
        </label>
        <label className="text-sm">{T('Label', 'লেবেল')}<input className="input w-full" name="label" /></label>
        <label className="text-sm">{T('Campaign', 'ক্যাম্পেইন')}<input className="input w-full" name="campaign" /></label>
        <label className="text-sm">{T('Custom code (optional)', 'নিজস্ব কোড (ঐচ্ছিক)')}<input className="input w-full" name="code" pattern="[A-Za-z0-9_-]{3,32}" /></label>
        <label className="text-sm">utm_source<input className="input w-full" name="utmSource" placeholder="print" /></label>
        <label className="text-sm">utm_medium<input className="input w-full" name="utmMedium" placeholder="qr" /></label>
        <label className="text-sm">utm_campaign<input className="input w-full" name="utmCampaign" /></label>
        <div className="md:col-span-3"><button className="btn">{T('Create link + QR', 'লিংক + QR তৈরি করুন')}</button></div>
      </form>

      {links.length === 0 ? (
        <p className="card text-sm text-slate-500">{T('No short links yet.', 'এখনো কোনো শর্ট লিংক নেই।')}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {links.map((l) => {
            const qr = `/api/v1/qr/${l.code}`;
            const short = `${base}/q/${l.code}`;
            return (
              <li key={l.id} className="card flex gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`${qr}?format=svg&size=256`} alt={`QR ${l.code}`} width={112} height={112} className="h-28 w-28 shrink-0 rounded bg-white p-1" />
                <div className="min-w-0 flex-1 space-y-1 text-sm">
                  <div className="font-semibold">{l.label}</div>
                  <div className="truncate font-mono text-xs">{short}</div>
                  <a className="block truncate text-xs text-slate-500 underline" href={l.targetUrl} target="_blank" rel="noreferrer">{l.targetUrl}</a>
                  <div className="text-xs">
                    {T('Scans', 'স্ক্যান')} {fmt(l.scans)} · {T('Clicks', 'ক্লিক')} {fmt(l.clicks)} · {T('30 days', '৩০ দিন')} {fmt(l.last30)}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a className="btn-ghost py-1 text-xs" href={`${qr}?format=png&size=1024`} download>PNG</a>
                    <a className="btn-ghost py-1 text-xs" href={`${qr}?format=png&size=4096`} download>{T('PNG print', 'প্রিন্ট PNG')}</a>
                    <a className="btn-ghost py-1 text-xs" href={`${qr}?format=svg`} download>SVG</a>
                    <form action={deleteLinkAction.bind(null, locale, l.id)}>
                      <button className="btn-ghost py-1 text-xs text-red-700">{T('Delete', 'মুছুন')}</button>
                    </form>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
