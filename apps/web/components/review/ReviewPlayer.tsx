'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatTimecode } from '@ams/domain';

export interface PlayerComment {
  id: string;
  body: string;
  author: string;
  timecodeMs: number | null;
  x: number | null;
  y: number | null;
  drawing: [number, number][][] | null;
  resolved: boolean;
  parentId: string | null;
  createdAt: string;
  mine: boolean;
}

type Mode = 'none' | 'pin' | 'draw';
const FPS = 25;

/**
 * Frame-accurate review: video/image/audio/PDF with timeline comment markers, pin or draw on
 * the frame, frame stepping, threaded replies, resolve, and side-by-side version compare.
 */
export function ReviewPlayer(props: {
  locale: string;
  src: string;
  mime: string;
  compare?: { src: string; label: string } | null;
  label: string;
  comments: PlayerComment[];
  canComment: boolean;
  canResolveAll: boolean;
  onAdd: (p: { body: string; timecodeMs?: number | null; x?: number | null; y?: number | null; drawing?: [number, number][][] | null; parentId?: string | null }) => Promise<{ ok: boolean; error?: string }>;
  onResolve: (id: string, resolved: boolean) => Promise<{ ok: boolean; error?: string }>;
  onMeta?: (m: { durationS?: number; width?: number; height?: number }) => Promise<void>;
}) {
  const { locale, src, mime, compare, comments } = props;
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const router = useRouter();
  const isVideo = mime.startsWith('video/');
  const isAudio = mime.startsWith('audio/');
  const isImage = mime.startsWith('image/');
  const isPdf = mime === 'application/pdf';
  const timed = isVideo || isAudio;

  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const other = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [mode, setMode] = useState<Mode>('none');
  const [pin, setPin] = useState<{ x: number; y: number } | null>(null);
  const [strokes, setStrokes] = useState<[number, number][][]>([]);
  const [body, setBody] = useState('');
  const [stamp, setStamp] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const drawing = useRef(false);

  const top = comments.filter((c) => !c.parentId).sort((a, b) => (a.timecodeMs ?? -1) - (b.timecodeMs ?? -1) || a.createdAt.localeCompare(b.createdAt));
  const shown = top.filter((c) => showResolved || !c.resolved);
  const replies = (id: string) => comments.filter((c) => c.parentId === id);

  const seek = useCallback((ms: number) => {
    const m = media.current;
    if (!m) return;
    m.pause();
    m.currentTime = ms / 1000;
    if (other.current) other.current.currentTime = ms / 1000;
  }, []);

  const step = (frames: number) => {
    const m = media.current;
    if (!m) return;
    m.pause();
    m.currentTime = Math.max(0, Math.min(m.duration || 0, m.currentTime + frames / FPS));
  };
  const toggle = () => {
    const m = media.current;
    if (!m) return;
    if (m.paused) void m.play();
    else m.pause();
  };

  // keyboard: space play/pause, arrows frame step (not while typing)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || !timed) return;
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(e.shiftKey ? -FPS : -1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); step(e.shiftKey ? FPS : 1); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  // keep compare video in sync
  useEffect(() => {
    const m = media.current, o = other.current;
    if (!m || !o) return;
    const sync = () => {
      if (Math.abs(o.currentTime - m.currentTime) > 0.15) o.currentTime = m.currentTime;
      if (m.paused !== o.paused) (m.paused ? o.pause() : void o.play());
    };
    m.addEventListener('timeupdate', sync);
    m.addEventListener('play', sync);
    m.addEventListener('pause', sync);
    m.addEventListener('seeked', sync);
    return () => {
      m.removeEventListener('timeupdate', sync);
      m.removeEventListener('play', sync);
      m.removeEventListener('pause', sync);
      m.removeEventListener('seeked', sync);
    };
  }, [compare]);

  // draw overlay: own strokes/pin while composing, else comments near the playhead (or selected)
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.width = r.width * devicePixelRatio;
    c.height = r.height * devicePixelRatio;
    const g = c.getContext('2d')!;
    g.scale(devicePixelRatio, devicePixelRatio);
    const W = r.width, H = r.height;
    const paint = (s: [number, number][][], p: { x: number; y: number } | null, color: string) => {
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineWidth = 3;
      g.lineJoin = 'round';
      for (const line of s) {
        g.beginPath();
        line.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)));
        g.stroke();
      }
      if (p) {
        g.beginPath();
        g.arc(p.x * W, p.y * H, 9, 0, Math.PI * 2);
        g.lineWidth = 3;
        g.stroke();
      }
    };
    if (strokes.length || pin) paint(strokes, pin, '#f43f5e');
    const near = top.filter((x) => x.id === selected || (!x.resolved && timed && x.timecodeMs != null && Math.abs(x.timecodeMs - t * 1000) < 500) || (!timed && x.id === selected));
    for (const x of near) paint(x.drawing ?? [], x.x != null && x.y != null ? { x: Number(x.x), y: Number(x.y) } : null, x.id === selected ? '#14b8a6' : '#facc15');
  });

  const rel = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))] as [number, number];
  };
  const startCompose = () => {
    media.current?.pause();
    if (stamp == null && timed) setStamp(Math.round((media.current?.currentTime ?? 0) * 1000));
  };
  const onDown = (e: React.PointerEvent) => {
    if (mode === 'none') return;
    startCompose();
    const p = rel(e);
    if (mode === 'pin') setPin({ x: p[0], y: p[1] });
    else {
      drawing.current = true;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      setStrokes((s) => [...s, [p]]);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const p = rel(e);
    setStrokes((s) => {
      const last = s[s.length - 1]!;
      const prev = last[last.length - 1]!;
      if (Math.hypot(prev[0] - p[0], prev[1] - p[1]) < 0.004) return s;
      return [...s.slice(0, -1), [...last, [Number(p[0].toFixed(4)), Number(p[1].toFixed(4))] as [number, number]]];
    });
  };
  const onUp = () => (drawing.current = false);

  const clearDraft = () => {
    setBody('');
    setPin(null);
    setStrokes([]);
    setStamp(null);
    setMode('none');
  };
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    setErr('');
    const r = await props.onAdd({ body, timecodeMs: timed ? stamp ?? Math.round((media.current?.currentTime ?? 0) * 1000) : null, x: pin?.x ?? null, y: pin?.y ?? null, drawing: strokes.length ? strokes : null });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? 'error');
    clearDraft();
    router.refresh();
  };
  const sendReply = async (parentId: string) => {
    if (!reply.trim()) return;
    setBusy(true);
    const r = await props.onAdd({ body: reply, parentId });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? 'error');
    setReply('');
    setReplyTo(null);
    router.refresh();
  };
  const resolve = async (id: string, v: boolean) => {
    const r = await props.onResolve(id, v);
    if (!r.ok) setErr(r.error ?? 'error');
    router.refresh();
  };

  const mediaEl = (ref: React.Ref<HTMLVideoElement & HTMLAudioElement> | null, s: string, main: boolean) =>
    isVideo ? (
      <video
        ref={ref}
        src={s}
        className="block max-h-[70vh] w-full bg-black"
        preload="metadata"
        playsInline
        muted={!main}
        onTimeUpdate={main ? (e) => setT(e.currentTarget.currentTime) : undefined}
        onLoadedMetadata={main ? (e) => {
          const v = e.currentTarget;
          setDur(v.duration);
          void props.onMeta?.({ durationS: Number(v.duration.toFixed(3)), width: v.videoWidth, height: v.videoHeight });
        } : undefined}
        onPlay={main ? () => setPlaying(true) : undefined}
        onPause={main ? () => setPlaying(false) : undefined}
        onClick={main && mode === 'none' ? toggle : undefined}
      />
    ) : isAudio ? (
      <audio ref={ref} src={s} preload="metadata" className="w-full" onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onLoadedMetadata={(e) => { setDur(e.currentTarget.duration); void props.onMeta?.({ durationS: Number(e.currentTarget.duration.toFixed(3)) }); }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
    ) : isImage ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={s} alt={props.label} className="block max-h-[70vh] w-full object-contain" />
    ) : (
      <iframe src={s} title={props.label} className="h-[70vh] w-full" />
    );

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_360px]">
      <div className="space-y-2">
        <div className={compare ? 'grid grid-cols-2 gap-2' : ''}>
          <figure className="relative">
            {mediaEl(media, src, true)}
            {(isVideo || isImage) && (
              <canvas
                ref={canvas}
                className={`absolute inset-0 h-full w-full ${mode === 'none' ? 'pointer-events-none' : 'cursor-crosshair touch-none'}`}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                aria-label={T('Annotation layer', 'চিহ্ন দেওয়ার স্তর')}
              />
            )}
            {compare && <figcaption className="text-center text-xs text-slate-500">{props.label}</figcaption>}
          </figure>
          {compare && (
            <figure>
              {isVideo ? <video ref={other} src={compare.src} className="block max-h-[70vh] w-full bg-black" preload="metadata" muted playsInline /> : isImage ? <img src={compare.src} alt={compare.label} className="block max-h-[70vh] w-full object-contain" /> : <p className="text-sm">-</p>}
              <figcaption className="text-center text-xs text-slate-500">{compare.label}</figcaption>
            </figure>
          )}
        </div>

        {timed && (
          <div className="space-y-1">
            <div className="relative h-6 cursor-pointer rounded bg-slate-200" role="slider" aria-label={T('Timeline', 'টাইমলাইন')} aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} tabIndex={0}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                seek(((e.clientX - r.left) / r.width) * dur * 1000);
              }}>
              <div className="absolute inset-y-0 left-0 rounded bg-teal-600/40" style={{ width: `${dur ? (t / dur) * 100 : 0}%` }} />
              {dur > 0 && shown.filter((c) => c.timecodeMs != null).map((c) => (
                <button key={c.id} type="button" title={`${formatTimecode(c.timecodeMs!)} ${c.body}`} aria-label={`${T('Comment at', 'মন্তব্য')} ${formatTimecode(c.timecodeMs!)}`}
                  className={`absolute top-0 h-6 w-1.5 -translate-x-1/2 rounded ${c.id === selected ? 'bg-teal-700' : c.resolved ? 'bg-slate-400' : 'bg-amber-500'}`}
                  style={{ left: `${Math.min(100, (c.timecodeMs! / 1000 / dur) * 100)}%` }}
                  onClick={(e) => { e.stopPropagation(); setSelected(c.id); seek(c.timecodeMs!); }} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button type="button" className="btn-ghost" onClick={() => step(-1)} aria-label={T('Previous frame', 'আগের ফ্রেম')}>◀|</button>
              <button type="button" className="btn" onClick={toggle}>{playing ? '❚❚' : '▶'}</button>
              <button type="button" className="btn-ghost" onClick={() => step(1)} aria-label={T('Next frame', 'পরের ফ্রেম')}>|▶</button>
              <span className="font-mono tabular-nums">{formatTimecode(t * 1000)} / {formatTimecode(dur * 1000)}</span>
              <span className="text-xs text-slate-500">{T('Space play/pause · ←/→ one frame · Shift+←/→ one second', 'স্পেস চালু/বন্ধ · ←/→ এক ফ্রেম · Shift+←/→ এক সেকেন্ড')}</span>
            </div>
          </div>
        )}
      </div>

      <aside className="space-y-2">
        {props.canComment && (
          <div className="card space-y-2">
            {(isVideo || isImage) && (
              <div className="flex gap-1 text-xs" role="group" aria-label={T('Mark on frame', 'ফ্রেমে চিহ্ন')}>
                <button type="button" className={mode === 'pin' ? 'btn' : 'btn-ghost'} aria-pressed={mode === 'pin'} onClick={() => setMode(mode === 'pin' ? 'none' : 'pin')}>📍 {T('Pin', 'পিন')}</button>
                <button type="button" className={mode === 'draw' ? 'btn' : 'btn-ghost'} aria-pressed={mode === 'draw'} onClick={() => setMode(mode === 'draw' ? 'none' : 'draw')}>✏ {T('Draw', 'আঁকুন')}</button>
                {(pin || strokes.length > 0) && <button type="button" className="btn-ghost" onClick={() => { setPin(null); setStrokes([]); }}>{T('Clear', 'মুছুন')}</button>}
              </div>
            )}
            <label className="block">
              <span className="label">
                {T('Comment', 'মন্তব্য')}{timed && <> @ <span className="font-mono">{formatTimecode(stamp ?? t * 1000)}</span></>}
              </span>
              <textarea className="input w-full" rows={3} value={body} onFocus={startCompose} onChange={(e) => setBody(e.target.value)} placeholder={T('What should change here?', 'এখানে কী বদলাতে হবে?')} />
            </label>
            {err && <p role="alert" className="text-xs text-red-700">{err}</p>}
            <div className="flex gap-2">
              <button type="button" className="btn" disabled={busy || !body.trim()} onClick={submit}>{T('Add comment', 'মন্তব্য দিন')}</button>
              {(body || stamp != null) && <button type="button" className="btn-ghost" onClick={clearDraft}>{T('Cancel', 'বাতিল')}</button>}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between text-sm">
          <b>{T('Comments', 'মন্তব্য')} ({top.filter((c) => !c.resolved).length} {T('open', 'খোলা')})</b>
          <label className="text-xs"><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> {T('show resolved', 'সমাধান হওয়া দেখান')}</label>
        </div>
        <ol className="max-h-[60vh] space-y-2 overflow-y-auto">
          {shown.map((c) => (
            <li key={c.id} className={`rounded border p-2 text-sm ${c.id === selected ? 'border-teal-600 bg-teal-50' : 'border-slate-200'} ${c.resolved ? 'opacity-60' : ''}`}>
              <button type="button" className="block w-full text-left" onClick={() => { setSelected(c.id); if (c.timecodeMs != null) seek(c.timecodeMs); }}>
                <span className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                  {c.timecodeMs != null && <span className="badge font-mono">{formatTimecode(c.timecodeMs)}</span>}
                  {(c.x != null || c.drawing) && <span>{c.drawing ? '✏' : '📍'}</span>}
                  <b className="text-slate-700">{c.author}</b> · {c.createdAt.slice(0, 16).replace('T', ' ')}
                </span>
                <span className={`mt-1 block whitespace-pre-wrap ${c.resolved ? 'line-through' : ''}`}>{c.body}</span>
              </button>
              {replies(c.id).map((r) => (
                <p key={r.id} className="ml-3 mt-1 border-l-2 pl-2 text-xs"><b>{r.author}</b>: {r.body}</p>
              ))}
              <div className="mt-1 flex gap-2 text-xs">
                {props.canComment && <button type="button" className="text-teal-700 underline" onClick={() => setReplyTo(replyTo === c.id ? null : c.id)}>{T('Reply', 'উত্তর')}</button>}
                {(props.canResolveAll || c.mine) && <button type="button" className="text-teal-700 underline" onClick={() => resolve(c.id, !c.resolved)}>{c.resolved ? T('Reopen', 'আবার খুলুন') : T('Resolve', 'সমাধান')}</button>}
              </div>
              {replyTo === c.id && (
                <div className="mt-1 flex gap-1">
                  <input className="input flex-1 text-xs" value={reply} onChange={(e) => setReply(e.target.value)} aria-label={T('Reply', 'উত্তর')} />
                  <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={() => sendReply(c.id)}>{T('Send', 'পাঠান')}</button>
                </div>
              )}
            </li>
          ))}
          {shown.length === 0 && <li className="text-sm text-slate-500">{T('No comments.', 'কোনো মন্তব্য নেই।')}</li>}
        </ol>
        {isPdf && <p className="text-xs text-slate-500">{T('PDF: comments apply to the whole file.', 'PDF: মন্তব্য পুরো ফাইলের জন্য।')}</p>}
      </aside>
    </div>
  );
}
