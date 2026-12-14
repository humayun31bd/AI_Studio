import { requireAdmin } from '../guard';
import { serverStatus, level, fmtBytes, fmtDuration, type Level } from '@/lib/server-status';
import { AutoRefresh } from '@/components/AutoRefresh';

export const dynamic = 'force-dynamic';

const COLORS: Record<Level, string> = { ok: 'bg-teal-600', warn: 'bg-amber-500', critical: 'bg-red-600' };
const BADGE: Record<Level, string> = { ok: 'bg-green-100 text-green-800', warn: 'bg-amber-100 text-amber-800', critical: 'bg-red-100 text-red-800' };

function Meter({ label, pct, detail }: { label: string; pct: number; detail: string }) {
  const l = level(pct);
  return (
    <div className="card space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{label}</span>
        <span className={`badge ${BADGE[l]}`}>{pct}%</span>
      </div>
      <div className="h-3 rounded bg-slate-200" role="meter" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-3 rounded ${COLORS[l]}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <p className="text-sm text-slate-600">{detail}</p>
    </div>
  );
}

/** Settings > Server: live resource capacity of the host (admin only). */
export default async function ServerPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin(locale);
  const s = await serverStatus();
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const workerOk = s.queue.workerLastDoneMin !== null && s.queue.workerLastDoneMin < 30 && s.queue.stuck === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{T('Server status', 'সার্ভার স্ট্যাটাস')}</h1>
        <span className="text-sm text-slate-500">{s.host.name} · {s.host.platform} · Node {s.host.node}</span>
        <AutoRefresh seconds={30} label={T('Auto refresh 30s', 'স্বয়ংক্রিয় রিফ্রেশ ৩০সে')} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Meter label="CPU" pct={s.cpu.pct} detail={`${s.cpu.cores} ${T('cores', 'কোর')} · ${s.cpu.model}`} />
        <Meter label={T('Memory (RAM)', 'মেমরি (RAM)')} pct={s.memory.pct} detail={`${fmtBytes(s.memory.used)} / ${fmtBytes(s.memory.total)} · ${T('app', 'অ্যাপ')} ${fmtBytes(s.memory.appRss)}`} />
        {s.disk ? (
          <Meter label={T('Disk', 'ডিস্ক')} pct={s.disk.pct} detail={`${fmtBytes(s.disk.used)} / ${fmtBytes(s.disk.total)} · ${T('free', 'খালি')} ${fmtBytes(s.disk.free)}`} />
        ) : (
          <div className="card text-sm text-slate-500">{T('Disk info unavailable', 'ডিস্কের তথ্য পাওয়া যায়নি')}</div>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <section className="card text-sm">
          <h2 className="mb-2 font-semibold">{T('Storage', 'স্টোরেজ')}</h2>
          <dl className="grid grid-cols-2 gap-1">
            <dt>{T('Uploaded files', 'আপলোড করা ফাইল')}</dt><dd>{s.uploads.files}{s.uploads.partial ? '+' : ''} · {fmtBytes(s.uploads.bytes)}</dd>
            <dt>{T('Upload folder', 'আপলোড ফোল্ডার')}</dt><dd className="break-all">{s.uploads.path}</dd>
            <dt>{T('Database size', 'ডাটাবেস সাইজ')}</dt><dd>{fmtBytes(s.db.bytes)}</dd>
          </dl>
        </section>
        <section className="card text-sm">
          <h2 className="mb-2 flex items-center gap-2 font-semibold">
            {T('Background worker & queue', 'ব্যাকগ্রাউন্ড ওয়ার্কার ও কিউ')}
            <span className={`badge ${workerOk ? BADGE.ok : BADGE.warn}`}>{workerOk ? T('healthy', 'ঠিক আছে') : T('check', 'দেখুন')}</span>
          </h2>
          <dl className="grid grid-cols-2 gap-1">
            <dt>{T('Queued', 'অপেক্ষমাণ')}</dt><dd>{s.queue.queued}</dd>
            <dt>{T('Running', 'চলছে')}</dt><dd>{s.queue.running}{s.queue.stuck ? ` (${s.queue.stuck} ${T('stuck >15m', 'আটকে >১৫মি')})` : ''}</dd>
            <dt>{T('Failed', 'ব্যর্থ')}</dt><dd className={s.queue.failed ? 'font-semibold text-red-700' : ''}>{s.queue.failed}</dd>
            <dt>{T('Last job finished', 'শেষ কাজ সম্পন্ন')}</dt><dd>{s.queue.workerLastDoneMin === null ? '-' : `${s.queue.workerLastDoneMin} ${T('min ago', 'মিনিট আগে')}`}</dd>
          </dl>
        </section>
      </div>

      <section className="card text-sm">
        <dl className="grid grid-cols-2 gap-1 md:grid-cols-4">
          <dt>{T('Server uptime', 'সার্ভার আপটাইম')}</dt><dd>{fmtDuration(s.host.uptimeS)}</dd>
          <dt>{T('App uptime', 'অ্যাপ আপটাইম')}</dt><dd>{fmtDuration(s.host.appUptimeS)}</dd>
          <dt>{T('Load avg (1/5/15m)', 'লোড গড় (১/৫/১৫মি)')}</dt><dd>{s.cpu.load.map((x) => x.toFixed(2)).join(' / ')}</dd>
        </dl>
        <p className="mt-2 text-xs text-slate-500">{T('Green < 75%, amber 75-90%, red > 90%.', 'সবুজ < ৭৫%, হলুদ ৭৫-৯০%, লাল > ৯০%।')}</p>
      </section>
    </div>
  );
}
