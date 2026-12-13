import { prisma } from '@ams/db';
import { modelForTier } from '@ams/ai';
import { requireAdmin } from '../guard';
import { promptLibrary } from '@/lib/production';
import { activatePromptAction, savePromptAction } from './actions';

export const dynamic = 'force-dynamic';

/** Admin > AI prompts: edit each agent's prompt as a new version, switch versions, see usage. */
export default async function Prompts({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ saved?: string; error?: string; open?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireAdmin(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const lib = await promptLibrary(actor.orgId);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const usage = await prisma.aiRun.groupBy({ by: ['agent', 'status'], where: { orgId: actor.orgId, createdAt: { gte: since } }, _count: { _all: true }, _sum: { costUsd: true } });
  const use = (k: string) => {
    const rows = usage.filter((u) => u.agent === k);
    const n = rows.reduce((a, r) => a + r._count._all, 0);
    const failed = rows.filter((r) => r.status === 'failed').reduce((a, r) => a + r._count._all, 0);
    const cost = rows.reduce((a, r) => a + Number(r._sum.costUsd ?? 0), 0);
    return { n, failed, cost };
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{T('AI prompt library', 'AI প্রম্পট লাইব্রেরি')}</h1>
      <p className="text-sm text-slate-600">{T('Each save creates a new version and makes it active; older versions stay and can be switched back. The output format (JSON schema) and the {{placeholders}} are fixed in code so the app can read the result. AI output is always a draft for a person to accept.', 'প্রতিবার সেভে নতুন ভার্সন হয় এবং সেটি চালু হয়; পুরনো ভার্সন থাকে, আবার চালু করা যায়। আউটপুট ফরম্যাট ও {{placeholder}} কোডে নির্দিষ্ট। AI এর ফল সবসময় খসড়া, মানুষ গ্রহণ করে।')}</p>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.saved && !sp.error && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">{T('Saved', 'সেভ হয়েছে')}: {sp.saved}</p>}
      {lib.map((p) => {
        const u = use(p.key);
        const cur = p.active;
        return (
          <details key={p.key} id={`p-${p.key}`} className="card" open={sp.open === p.key || sp.saved === p.key}>
            <summary className="flex cursor-pointer flex-wrap items-center gap-2">
              <b className="font-mono">{p.key}</b>
              <span className="badge">{T('stage', 'ধাপ')} {p.stage}</span>
              <span className={`badge ${cur ? 'bg-purple-100 text-purple-800' : ''}`}>{cur ? `v${cur.version}` : T('built-in default', 'ডিফল্ট')}</span>
              <span className="text-xs text-slate-500">{T('model', 'মডেল')}: {modelForTier(cur?.model ?? p.tier)}</span>
              <span className="ml-auto text-xs text-slate-500">{T('30 days', '৩০ দিন')}: {u.n} {T('runs', 'বার')}{u.failed ? `, ${u.failed} ${T('failed', 'ব্যর্থ')}` : ''} · ${u.cost.toFixed(2)}</span>
            </summary>
            <form action={savePromptAction.bind(null, locale, p.key)} className="mt-3 space-y-2">
              <label className="block"><span className="label">{T('System prompt', 'সিস্টেম প্রম্পট')}</span>
                <textarea name="system" rows={6} className="input w-full font-mono text-xs" defaultValue={cur?.system ?? p.def.system} required minLength={20} />
              </label>
              <label className="block"><span className="label">{T('User template', 'ইউজার টেমপ্লেট')} <span className="text-xs text-slate-500">({T('must use exactly', 'ঠিক এগুলো থাকতে হবে')}: {p.vars.map((v) => `{{${v}}}`).join(' ')})</span></span>
                <textarea name="userTemplate" rows={4} className="input w-full font-mono text-xs" defaultValue={cur?.userTemplate ?? p.def.userTemplate} required />
              </label>
              <label className="block"><span className="label">{T('Model: small / mid / large tier, or an OpenRouter model id', 'মডেল: small / mid / large, অথবা OpenRouter মডেল আইডি')}</span>
                <input name="model" className="input w-full font-mono text-sm" defaultValue={cur?.model ?? p.tier} required pattern="[\w./:-]+" />
              </label>
              <button className="btn">{T('Save as new version', 'নতুন ভার্সন হিসেবে সেভ')}</button>
            </form>
            <ul className="mt-3 flex flex-wrap gap-2 text-xs">
              <li>
                <form action={activatePromptAction.bind(null, locale, p.key, 0)}><button className={cur ? 'btn-ghost' : 'btn'} disabled={!cur}>{T('built-in default', 'ডিফল্ট')}</button></form>
              </li>
              {p.versions.map((v) => (
                <li key={v.id}>
                  <form action={activatePromptAction.bind(null, locale, p.key, v.version)}>
                    <button className={v.active ? 'btn' : 'btn-ghost'} disabled={v.active} title={v.createdAt.toISOString()}>v{v.version} · {v.model}</button>
                  </form>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
