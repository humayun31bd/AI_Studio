import Link from 'next/link';
import type { ScriptBlock } from '@ams/domain';
import { ASPECTS } from '@ams/domain';
import { elevenlabs, fal } from '@ams/ai';
import { requireActor } from '@/lib/session';
import { loadProduction, voices } from '@/lib/production';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ScriptEditor } from '@/components/production/ScriptEditor';
import { approveScriptAction, createScriptAction, draftAction, localiseAction, renderAction, reopenScriptAction, retryRenderAction, saveScriptAction } from './actions';

export const dynamic = 'force-dynamic';

const TPL: Record<string, [string, string]> = {
  resize: ['Resize to formats', 'ফরম্যাটে রিসাইজ'],
  captions: ['Burn captions', 'ক্যাপশন বসানো'],
  tts: ['Voice-over (TTS)', 'ভয়েস-ওভার (TTS)'],
  voiceover: ['Add voice-over to video', 'ভিডিওতে ভয়েস যোগ'],
  image: ['AI images', 'AI ছবি'],
};

/** Studio > Job > Production: scripts (versions, AI draft, translate, approve) and render tools. */
export default async function Production({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale, id } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const d = await loadProduction(actor, id);
  const vs = d.keys.tts ? await voices() : [];
  const latest = (a: (typeof d.assets)[number]) => a.versions[0];
  const videos = d.assets.filter((a) => latest(a)?.mime.startsWith('video/'));
  const visuals = d.assets.filter((a) => /^(video|image)\//.test(latest(a)?.mime ?? ''));
  const audios = d.assets.filter((a) => latest(a)?.mime.startsWith('audio/'));
  const allVersions = d.scripts.flatMap((s) => s.versions.map((v) => ({ id: v.id, label: `${s.title} v${v.n}${v.id === s.approvedVersionId ? ' ✓' : ''} (${v.lang})` })));
  const busy = d.renders.some((r) => r.status === 'queued' || r.status === 'running') || d.runs.some((r) => r.status === 'queued' || r.status === 'running');
  const pick = (name: string, list: typeof d.assets, label: string) => (
    <label className="block"><span className="label text-xs">{label}</span>
      <select name={name} className="input w-full" required>
        {list.map((a) => <option key={a.id} value={latest(a)!.id}>{a.title} v{latest(a)!.n}</option>)}
      </select>
    </label>
  );
  const scriptPick = (required: boolean) => (
    <label className="block"><span className="label text-xs">{T('Script version', 'স্ক্রিপ্ট ভার্সন')}</span>
      <select name="scriptVersionId" className="input w-full" required={required}>
        {!required && <option value="">-</option>}
        {allVersions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
    </label>
  );

  return (
    <div className="space-y-4">
      <nav className="text-sm"><Link className="text-teal-700 underline" href={`/${locale}/studio/jobs/${id}`}>← {d.job.code} {d.job.title}</Link></nav>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{T('Production', 'প্রোডাকশন')}</h1>
        <span className="badge">{d.state}</span>
        <span className={`badge ${d.keys.llm ? 'bg-green-100 text-green-800' : 'bg-slate-100'}`}>{T('Script AI', 'স্ক্রিপ্ট AI')} {d.keys.llm ? '✓' : '✕'}</span>
        <span className={`badge ${d.keys.tts ? 'bg-green-100 text-green-800' : 'bg-slate-100'}`}>{T('Voice', 'ভয়েস')} {d.keys.tts ? '✓' : '✕'}</span>
        <span className={`badge ${d.keys.images ? 'bg-green-100 text-green-800' : 'bg-slate-100'}`}>{T('Images', 'ছবি')} {d.keys.images ? '✓' : '✕'}</span>
        {d.keys.demo && <span className="badge bg-purple-100 text-purple-800">{T('demo mode (AI_MOCK)', 'ডেমো মোড')}</span>}
        {d.budget && <span className={`badge ${d.budget.alert ? 'bg-amber-100 text-amber-800' : ''}`}>AI ${d.budget.spent.toFixed(2)} / ${d.budget.cap}</span>}
        {busy && <AutoRefresh seconds={4} label={T('working… auto-refresh', 'কাজ চলছে… অটো রিফ্রেশ')} />}
        <Link className="ml-auto text-sm text-teal-700 underline" href={`/${locale}/studio/jobs/${id}/review`}>{T('Files and review', 'ফাইল ও রিভিউ')} →</Link>
      </div>
      {(!d.keys.llm || !d.keys.tts || !d.keys.images) && actor.roles.includes('admin') && (
        <p className="text-xs text-slate-500">{T('Missing keys can be added in', 'বাকি কী যোগ করুন')} <Link className="underline" href={`/${locale}/admin/integrations#ai`}>Admin › {T('Settings', 'সেটিংস')}</Link>.</p>
      )}
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.ok && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">{sp.ok === 'ai' ? T('AI is writing. A new version appears here when ready.', 'AI লিখছে। তৈরি হলে নতুন ভার্সন এখানে আসবে।') : sp.ok === 'render' ? T('Queued. Results appear under Renders and in Files.', 'কিউতে আছে। ফলাফল রেন্ডার ও ফাইলে আসবে।') : T('Saved.', 'সেভ হয়েছে।')}</p>}

      {/* ------------------------------------------------------------- scripts */}
      <section className="space-y-3" aria-labelledby="h-scripts">
        <h2 id="h-scripts" className="text-lg font-semibold">{T('Scripts', 'স্ক্রিপ্ট')}</h2>
        {d.scripts.map((s) => {
          const versions = s.versions.map((v) => ({ id: v.id, n: v.n, lang: v.lang, blocks: (v.blocks as unknown as ScriptBlock[]).map((b) => ({ scene: b.scene ?? '', vo: b.vo ?? '', on_screen: b.on_screen ?? '', broll: b.broll ?? '', duration_s: Number(b.duration_s) || 0 })), note: v.note, aiGenerated: v.aiGenerated, createdAt: v.createdAt.toISOString() }));
          const top = versions[0]!;
          const runs = d.runs.filter((r) => r.entityId === s.id);
          const locked = s.status === 'approved';
          return (
            <article key={s.id} id={`s-${s.id}`} className="card space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{s.title}</h3>
                <span className={`badge ${locked ? 'bg-green-100 text-green-800' : ''}`}>{locked ? T('approved', 'অনুমোদিত') : T('draft', 'খসড়া')}</span>
                {runs.map((r) => (
                  <span key={r.id} className={`badge ${r.status === 'failed' ? 'bg-red-100 text-red-800' : 'bg-purple-100 text-purple-800'}`} title={r.error ?? ''}>
                    AI {r.agent}: {r.status}{r.status === 'failed' && r.error ? ` (${r.error.slice(0, 80)})` : ''}
                  </span>
                ))}
                <span className="ml-auto flex flex-wrap gap-2 text-xs">
                  <a className="text-teal-700 underline" href={`/api/v1/scripts/${top.id}/captions?format=srt`}>SRT</a>
                  <a className="text-teal-700 underline" href={`/api/v1/scripts/${top.id}/captions?format=vtt`}>VTT</a>
                  <a className="text-teal-700 underline" href={`/api/v1/scripts/${top.id}/captions?format=txt`}>{T('VO text', 'ভয়েস টেক্সট')}</a>
                </span>
              </div>

              <ScriptEditor key={top.id} locale={locale} versions={versions} approvedId={s.approvedVersionId} locked={locked} forbidden={d.forbidden} onSave={saveScriptAction.bind(null, locale, s.id)} />

              <div className="grid gap-3 md:grid-cols-3">
                <form action={draftAction.bind(null, locale, id, s.id)} className="space-y-1 rounded bg-purple-50 p-2 text-sm">
                  <b>✨ {T('AI draft / rewrite', 'AI খসড়া / নতুন করে লেখা')}</b>
                  <div className="flex gap-1">
                    <select name="language" className="input py-1" defaultValue={top.lang} aria-label={T('Language', 'ভাষা')}><option value="bn">বাংলা</option><option value="en">English</option></select>
                    <input name="format" className="input w-full py-1" defaultValue="Reel 9:16" aria-label={T('Format', 'ফরম্যাট')} />
                    <input name="duration" type="number" min={5} max={3600} className="input w-20 py-1" defaultValue={30} aria-label={T('Seconds', 'সেকেন্ড')} />
                  </div>
                  <textarea name="extra" rows={2} className="input w-full" placeholder={T('Extra direction (optional). Brief and brand kit are sent automatically.', 'অতিরিক্ত নির্দেশনা (ঐচ্ছিক)। ব্রিফ ও ব্র্যান্ড কিট নিজে থেকেই যায়।')} />
                  <button className="btn" disabled={locked}>{T('Generate new version', 'নতুন ভার্সন তৈরি')}</button>
                </form>
                <form action={localiseAction.bind(null, locale, id, s.id, top.id)} className="space-y-1 rounded bg-slate-50 p-2 text-sm">
                  <b>🌐 {T('Translate / adapt latest', 'সর্বশেষটি অনুবাদ / মানিয়ে নিন')}</b>
                  <select name="target" className="input w-full py-1" defaultValue={top.lang === 'bn' ? 'en' : 'bn'}><option value="bn">→ বাংলা</option><option value="en">→ English</option></select>
                  <button className="btn-ghost" disabled={locked}>{T('Translate as new version', 'নতুন ভার্সন হিসেবে অনুবাদ')}</button>
                </form>
                {locked ? (
                  <form action={reopenScriptAction.bind(null, locale, id, s.id)} className="space-y-1 rounded bg-green-50 p-2 text-sm">
                    <b>✓ {T('Approved', 'অনুমোদিত')} v{s.versions.find((v) => v.id === s.approvedVersionId)?.n}</b>
                    <button className="btn-ghost">{T('Reopen for edits', 'এডিটের জন্য খুলুন')}</button>
                  </form>
                ) : (
                  <form action={approveScriptAction.bind(null, locale, id, s.id, top.id)} className="space-y-1 rounded bg-green-50 p-2 text-sm">
                    <b>✓ {T('Approve latest', 'সর্বশেষটি অনুমোদন')} (v{top.n})</b>
                    <input name="override" className="input w-full py-1" placeholder={T('Override note if there are forbidden words', 'নিষিদ্ধ শব্দ থাকলে কারণ লিখুন')} />
                    <button className="btn">{T('Approve script', 'স্ক্রিপ্ট অনুমোদন')}</button>
                  </form>
                )}
              </div>
            </article>
          );
        })}
        <form action={createScriptAction.bind(null, locale, id)} className="card flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1"><span className="label">{T('New script title', 'নতুন স্ক্রিপ্টের নাম')}</span><input name="title" required maxLength={200} className="input w-full" placeholder={T('e.g. Eid Reel 30s', 'যেমন: ঈদ রিল ৩০ সেকেন্ড')} /></label>
          <select name="lang" className="input" aria-label={T('Language', 'ভাষা')}><option value="bn">বাংলা</option><option value="en">English</option></select>
          <button className="btn">{T('Add script', 'স্ক্রিপ্ট যোগ')}</button>
        </form>
      </section>

      {/* ------------------------------------------------------------- renders */}
      <section id="renders" className="space-y-3" aria-labelledby="h-renders">
        <h2 id="h-renders" className="text-lg font-semibold">{T('Render tools', 'রেন্ডার টুল')}</h2>
        {!d.canRender && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">{T(`Files are locked while the job is in ${d.state}. Renders are possible in production or after changes are requested.`, `জব ${d.state} অবস্থায় থাকায় ফাইল লক। প্রোডাকশন বা পরিবর্তন চাওয়ার পর রেন্ডার করা যাবে।`)}</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          <form action={renderAction.bind(null, locale, id)} className="card space-y-2 text-sm">
            <input type="hidden" name="template" value="resize" />
            <b>📐 {T('Resize to platform formats', 'প্ল্যাটফর্ম ফরম্যাটে রিসাইজ')}</b>
            {visuals.length ? pick('assetVersionId', visuals, T('Video or image', 'ভিডিও বা ছবি')) : <p className="text-xs text-slate-500">{T('Upload a video or image in Files first.', 'আগে ফাইলে ভিডিও বা ছবি আপলোড করুন।')}</p>}
            <fieldset className="flex flex-wrap gap-3"><legend className="label text-xs">{T('Formats', 'ফরম্যাট')}</legend>
              {Object.entries(ASPECTS).map(([k, v]) => <label key={k} className="text-xs"><input type="checkbox" name="aspects" value={k} defaultChecked={k === '9:16'} /> {k} <span className="text-slate-500">{v.label}</span></label>)}
            </fieldset>
            <select name="mode" className="input" aria-label={T('Fit', 'ফিট')}>
              <option value="blur">{T('Fit with blurred background', 'ঝাপসা ব্যাকগ্রাউন্ডসহ ফিট')}</option>
              <option value="pad">{T('Fit with black bars', 'কালো বর্ডারসহ ফিট')}</option>
              <option value="crop">{T('Fill (crop edges)', 'পূর্ণ (কিনারা কাটা)')}</option>
            </select>
            <button className="btn" disabled={!d.canRender || !visuals.length}>{T('Render', 'রেন্ডার')}</button>
          </form>

          <form action={renderAction.bind(null, locale, id)} className="card space-y-2 text-sm">
            <input type="hidden" name="template" value="captions" />
            <b>💬 {T('Burn Bangla/English captions', 'বাংলা/ইংরেজি ক্যাপশন বসান')}</b>
            {videos.length ? pick('assetVersionId', videos, T('Video', 'ভিডিও')) : <p className="text-xs text-slate-500">{T('Upload a video first.', 'আগে ভিডিও আপলোড করুন।')}</p>}
            {scriptPick(false)}
            <label className="block"><span className="label text-xs">{T('…or paste SRT (e.g. from speech-to-text)', '…অথবা SRT পেস্ট করুন')}</span><textarea name="srt" rows={3} className="input w-full font-mono text-xs" /></label>
            <label className="text-xs">{T('Font size (px, optional)', 'ফন্ট সাইজ (ঐচ্ছিক)')} <input name="fontSize" type="number" min={12} max={200} className="input w-20 py-0.5" /></label>
            <button className="btn" disabled={!d.canRender || !videos.length}>{T('Render', 'রেন্ডার')}</button>
          </form>

          <form action={renderAction.bind(null, locale, id)} className="card space-y-2 text-sm">
            <input type="hidden" name="template" value="tts" />
            <b>🎙 {T('Voice-over from script (ElevenLabs)', 'স্ক্রিপ্ট থেকে ভয়েস-ওভার (ElevenLabs)')}</b>
            {scriptPick(true)}
            {d.keys.tts ? (
              <div className="flex flex-wrap gap-1">
                <select name="voiceId" className="input flex-1" required aria-label={T('Voice', 'ভয়েস')}>
                  {vs.map((v) => <option key={v.voice_id} value={v.voice_id}>{v.name}{v.labels?.accent ? ` · ${v.labels.accent}` : ''}</option>)}
                </select>
                <select name="modelId" className="input" aria-label="Model">{elevenlabs.TTS_MODELS.map((m) => <option key={m}>{m}</option>)}</select>
                <input name="speed" type="number" min={0.7} max={1.2} step={0.05} defaultValue={1} className="input w-20" aria-label={T('Speed', 'গতি')} />
              </div>
            ) : <p className="text-xs text-slate-500">{d.keys.demo ? T('Demo mode: a placeholder tone is generated.', 'ডেমো মোড: পরীক্ষামূলক টোন তৈরি হবে।') : T('Add the ElevenLabs key in Admin › Settings.', 'Admin › সেটিংসে ElevenLabs কী দিন।')}</p>}
            <button className="btn" disabled={!d.canRender || !allVersions.length || (!d.keys.tts && !d.keys.demo)}>{T('Generate voice', 'ভয়েস তৈরি')}</button>
          </form>

          <form action={renderAction.bind(null, locale, id)} className="card space-y-2 text-sm">
            <input type="hidden" name="template" value="voiceover" />
            <b>🎬 {T('Put voice-over on video', 'ভিডিওতে ভয়েস-ওভার বসান')}</b>
            {videos.length && audios.length ? (
              <>
                {pick('assetVersionId', videos, T('Video', 'ভিডিও'))}
                {pick('audioVersionId', audios, T('Audio', 'অডিও'))}
              </>
            ) : <p className="text-xs text-slate-500">{T('Needs one video and one audio file in this job.', 'এই জবে একটি ভিডিও ও একটি অডিও লাগবে।')}</p>}
            <button className="btn" disabled={!d.canRender || !videos.length || !audios.length}>{T('Render', 'রেন্ডার')}</button>
          </form>

          <form action={renderAction.bind(null, locale, id)} className="card space-y-2 text-sm lg:col-span-2">
            <input type="hidden" name="template" value="image" />
            <b>🖼 {T('AI image variants (fal.ai)', 'AI ছবি (fal.ai)')}</b>
            <textarea name="prompt" rows={2} required minLength={3} maxLength={2000} className="input w-full" placeholder={T('Describe the image. Tip: write prompts in English for best results.', 'ছবির বর্ণনা দিন। ইংরেজিতে লিখলে ফল ভালো হয়।')} />
            <div className="flex flex-wrap gap-2">
              <select name="aspect" className="input" aria-label={T('Format', 'ফরম্যাট')}>{Object.keys(ASPECTS).map((k) => <option key={k}>{k}</option>)}</select>
              <select name="n" className="input" aria-label={T('Count', 'সংখ্যা')}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} {T('image(s)', 'টি ছবি')}</option>)}</select>
              <select name="model" className="input" aria-label="Model">{fal.IMAGE_MODELS.map((m) => <option key={m}>{m}</option>)}</select>
              <button className="btn" disabled={!d.canRender || (!d.keys.images && !d.keys.demo)}>{T('Generate', 'তৈরি')}</button>
            </div>
          </form>
        </div>

        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="text-left font-semibold">{T('Renders', 'রেন্ডার')}</caption>
            <thead><tr className="text-left text-xs text-slate-500"><th>{T('When', 'কখন')}</th><th>{T('Tool', 'টুল')}</th><th>{T('Status', 'অবস্থা')}</th><th>{T('Result', 'ফলাফল')}</th><th /></tr></thead>
            <tbody>
              {d.renders.map((r) => {
                const outs = ((r.params as { outputs?: string[] }).outputs ?? []) as string[];
                return (
                  <tr key={r.id} className="border-t align-top">
                    <td className="whitespace-nowrap py-1 text-xs">{r.createdAt.toISOString().slice(5, 16).replace('T', ' ')}</td>
                    <td>{T(...(TPL[r.template] ?? [r.template, r.template]))}</td>
                    <td><span className={`badge ${r.status === 'done' ? 'bg-green-100 text-green-800' : r.status === 'failed' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'}`}>{r.status}</span></td>
                    <td className="text-xs">
                      {outs.map((v, i) => <Link key={v} className="mr-2 text-teal-700 underline" href={`/${locale}/studio/jobs/${id}/review/${v}`}>{T('file', 'ফাইল')} {i + 1}</Link>)}
                      {r.log && <span className={r.status === 'failed' ? 'text-red-700' : 'text-slate-500'}>{r.log}</span>}
                    </td>
                    <td>{r.status === 'failed' && <form action={retryRenderAction.bind(null, locale, id, r.id)}><button className="btn-ghost text-xs">{T('Retry', 'আবার')}</button></form>}</td>
                  </tr>
                );
              })}
              {!d.renders.length && <tr><td colSpan={5} className="py-2 text-slate-500">{T('No renders yet.', 'এখনো কোনো রেন্ডার নেই।')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
