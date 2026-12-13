'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { cuesFromScript, diffBlocks, scriptWarnings, totalDuration, type ScriptBlock } from '@ams/domain';

export interface EditorVersion {
  id: string;
  n: number;
  lang: string;
  blocks: ScriptBlock[];
  note: string | null;
  aiGenerated: boolean;
  createdAt: string;
}

type SaveFn = (p: { blocks: ScriptBlock[]; lang: string; note?: string }) => Promise<{ ok: boolean; error?: string; n?: number }>;

const EMPTY: ScriptBlock = { scene: '', vo: '', on_screen: '', broll: '', duration_s: 5 };
const FIELDS: { k: keyof ScriptBlock; en: string; bn: string; rows: number }[] = [
  { k: 'scene', en: 'Scene / visual', bn: 'দৃশ্য', rows: 2 },
  { k: 'vo', en: 'Voice-over', bn: 'ভয়েস-ওভার', rows: 3 },
  { k: 'on_screen', en: 'On-screen text', bn: 'স্ক্রিনের লেখা', rows: 2 },
  { k: 'broll', en: 'B-roll', bn: 'বি-রোল', rows: 2 },
];

/** Block editor with live timing/forbidden-word warnings, caption preview and version diff. */
export function ScriptEditor(props: { locale: string; versions: EditorVersion[]; approvedId: string | null; locked: boolean; forbidden: string[]; targetS?: number; onSave: SaveFn }) {
  const { locale, versions } = props;
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const router = useRouter();
  const latest = versions[0]!;
  const [blocks, setBlocks] = useState<ScriptBlock[]>(latest.blocks.length ? latest.blocks : [EMPTY]);
  const [lang, setLang] = useState(latest.lang);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [diffWith, setDiffWith] = useState<string>(versions[1]?.id ?? '');
  const [showCaps, setShowCaps] = useState(false);

  const dirty = JSON.stringify(blocks) !== JSON.stringify(latest.blocks) || lang !== latest.lang;
  const warnings = useMemo(() => scriptWarnings(blocks, lang, { forbidden: props.forbidden, targetS: props.targetS }), [blocks, lang, props.forbidden, props.targetS]);
  const cues = useMemo(() => (showCaps ? cuesFromScript(blocks) : []), [blocks, showCaps]);
  const base = versions.find((v) => v.id === diffWith);
  const diff = base ? diffBlocks(base.blocks, blocks) : null;

  const set = (i: number, k: keyof ScriptBlock, v: string) => setBlocks((b) => b.map((x, j) => (j === i ? { ...x, [k]: k === 'duration_s' ? Number(v) || 0 : v } : x)));
  const move = (i: number, d: -1 | 1) => setBlocks((b) => {
    const j = i + d;
    if (j < 0 || j >= b.length) return b;
    const c = [...b];
    [c[i], c[j]] = [c[j]!, c[i]!];
    return c;
  });
  const save = async () => {
    setBusy(true);
    setMsg(null);
    const r = await props.onSave({ blocks, lang, note: note || undefined });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error ?? 'error' });
    setMsg({ ok: true, text: T(`Saved as v${r.n}`, `v${r.n} হিসেবে সেভ হয়েছে`) });
    setNote('');
    router.refresh();
  };
  const load = (v: EditorVersion) => {
    if (dirty && !confirm(T('Discard unsaved edits?', 'সেভ না করা পরিবর্তন বাদ দেবেন?'))) return;
    setBlocks(v.blocks);
    setLang(v.lang);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1">{T('Language', 'ভাষা')}
          <select className="input py-1" value={lang} onChange={(e) => setLang(e.target.value)} disabled={props.locked}>
            <option value="bn">বাংলা</option>
            <option value="en">English</option>
          </select>
        </label>
        <span className="badge">{blocks.length} {T('blocks', 'ব্লক')} · {totalDuration(blocks)}s</span>
        {dirty && <span className="badge bg-amber-100 text-amber-800">{T('unsaved', 'সেভ হয়নি')}</span>}
        <label className="ml-auto flex items-center gap-1 text-xs"><input type="checkbox" checked={showCaps} onChange={(e) => setShowCaps(e.target.checked)} /> {T('caption preview', 'ক্যাপশন প্রিভিউ')}</label>
      </div>

      {warnings.length > 0 && (
        <ul className="rounded bg-amber-50 p-2 text-xs text-amber-900" aria-label={T('Warnings', 'সতর্কতা')}>
          {warnings.map((w) => <li key={w}>⚠ {w}</li>)}
        </ul>
      )}

      <ol className="space-y-2">
        {blocks.map((b, i) => {
          const ch = diff?.[i];
          return (
            <li key={i} className={`rounded border p-2 ${ch?.kind === 'added' ? 'border-green-400 bg-green-50' : ch?.kind === 'changed' ? 'border-amber-300' : 'border-slate-200'}`}>
              <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                <b>#{i + 1}</b>
                <label className="flex items-center gap-1">{T('sec', 'সেকেন্ড')}
                  <input type="number" min={0} step={0.5} className="input w-20 py-0.5" value={b.duration_s} disabled={props.locked} onChange={(e) => set(i, 'duration_s', e.target.value)} />
                </label>
                {ch && ch.kind !== 'same' && <span className="badge">{ch.kind}{ch.kind === 'changed' ? `: ${ch.fields.join(', ')}` : ''}</span>}
                {!props.locked && (
                  <span className="ml-auto flex gap-1">
                    <button type="button" className="btn-ghost px-1" onClick={() => move(i, -1)} aria-label={T('Move up', 'উপরে')}>↑</button>
                    <button type="button" className="btn-ghost px-1" onClick={() => move(i, 1)} aria-label={T('Move down', 'নিচে')}>↓</button>
                    <button type="button" className="btn-ghost px-1" onClick={() => setBlocks((x) => [...x.slice(0, i + 1), { ...EMPTY }, ...x.slice(i + 1)])} aria-label={T('Insert block after', 'পরে ব্লক যোগ')}>＋</button>
                    <button type="button" className="btn-ghost px-1" disabled={blocks.length < 2} onClick={() => setBlocks((x) => x.filter((_, j) => j !== i))} aria-label={T('Delete block', 'ব্লক মুছুন')}>✕</button>
                  </span>
                )}
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {FIELDS.map((f) => (
                  <label key={f.k} className={`block ${ch?.fields.includes(f.k) && ch.kind === 'changed' ? 'rounded ring-2 ring-amber-300' : ''}`}>
                    <span className="label text-xs">{bn ? f.bn : f.en}</span>
                    <textarea className="input w-full text-sm" rows={f.rows} value={String(b[f.k] ?? '')} disabled={props.locked} onChange={(e) => set(i, f.k, e.target.value)} />
                    {ch?.kind === 'changed' && ch.fields.includes(f.k) && base?.blocks[i] && <span className="block text-xs text-slate-500 line-through">{String(base.blocks[i]![f.k])}</span>}
                  </label>
                ))}
              </div>
            </li>
          );
        })}
        {diff?.filter((d) => d.kind === 'removed').map((d) => (
          <li key={`rm${d.i}`} className="rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800 line-through">#{d.i + 1} {base!.blocks[d.i]!.vo || base!.blocks[d.i]!.scene}</li>
        ))}
      </ol>

      {showCaps && (
        <div className="rounded bg-slate-900 p-2 font-mono text-xs text-white">
          {cues.map((c, i) => <p key={i}><span className="text-slate-400">{c.start.toFixed(1)}–{c.end.toFixed(1)}s</span> {c.text}</p>)}
          {!cues.length && <p>{T('No voice-over yet.', 'এখনো ভয়েস-ওভার নেই।')}</p>}
        </div>
      )}

      {!props.locked && (
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setBlocks((x) => [...x, { ...EMPTY }])}>＋ {T('Block', 'ব্লক')}</button>
          <label className="min-w-0 flex-1"><span className="label text-xs">{T('Version note (optional)', 'ভার্সন নোট (ঐচ্ছিক)')}</span>
            <input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </label>
          <button type="button" className="btn" disabled={busy || (!dirty && !note)} onClick={save}>{busy ? '…' : T('Save new version', 'নতুন ভার্সন সেভ')}</button>
        </div>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.text}</p>}

      <details>
        <summary className="cursor-pointer text-sm text-teal-700">{T('Versions', 'ভার্সন')} ({versions.length})</summary>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <label>{T('Highlight changes vs', 'পরিবর্তন দেখান, তুলনা')}:{' '}
            <select className="input py-0.5" value={diffWith} onChange={(e) => setDiffWith(e.target.value)}>
              <option value="">-</option>
              {versions.map((v) => <option key={v.id} value={v.id}>v{v.n}</option>)}
            </select>
          </label>
        </div>
        <ul className="mt-2 space-y-1 text-xs">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-2 border-b py-1">
              <b>v{v.n}</b>
              {v.aiGenerated && <span className="badge bg-purple-100 text-purple-800">AI</span>}
              {v.id === props.approvedId && <span className="badge bg-green-100 text-green-800">{T('approved', 'অনুমোদিত')}</span>}
              <span>{v.lang} · {totalDuration(v.blocks)}s · {v.createdAt.slice(0, 16).replace('T', ' ')}</span>
              {v.note && <span className="whitespace-pre-wrap text-slate-500">{v.note}</span>}
              {!props.locked && <button type="button" className="ml-auto text-teal-700 underline" onClick={() => load(v)}>{T('Load into editor', 'এডিটরে আনুন')}</button>}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
