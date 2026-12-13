import { openDelivery } from '@/lib/review';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Download', robots: { index: false } };

const mb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

/** Public delivery page: no login, valid until expiry or revoke. */
export default async function Delivery({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params;
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const d = await openDelivery(token);
  if (!d) {
    return (
      <div className="card mx-auto max-w-xl text-center">
        <h1 className="text-xl font-semibold">{T('Link expired or not valid', 'লিংকের মেয়াদ শেষ বা ভুল লিংক')}</h1>
        <p className="mt-2 text-sm text-slate-600">{T('Please ask your account manager for a new link.', 'নতুন লিংকের জন্য আপনার অ্যাকাউন্ট ম্যানেজারকে বলুন।')}</p>
      </div>
    );
  }
  const total = d.files.reduce((a, f) => a + f.size, 0);
  return (
    <div className="card mx-auto max-w-2xl space-y-3">
      <h1 className="text-xl font-semibold">{d.pack.name}</h1>
      <p className="text-sm text-slate-600">{d.job.title} · {T('valid until', 'মেয়াদ')} {d.pack.expiresAt.toISOString().slice(0, 10)}</p>
      <a className="btn" href={`/api/v1/delivery/${token}/zip`}>⬇ {T('Download all (zip)', 'সব ডাউনলোড (zip)')} · {mb(total)}</a>
      <ul className="divide-y text-sm">
        {d.files.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="flex-1">{f.name}</span>
            <span className="text-xs text-slate-500">{mb(f.size)}</span>
            <a className="text-teal-700 underline" href={`/api/v1/delivery/${token}/file/${f.id}`}>{T('Download', 'ডাউনলোড')}</a>
            {f.sha256 && <span className="w-full font-mono text-[10px] text-slate-400">SHA-256 {f.sha256}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
