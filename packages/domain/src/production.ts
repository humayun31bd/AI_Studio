/**
 * AI production rules (roadmap step 3): script blocks, timing, captions from script, aspect presets.
 * Pure functions; ffmpeg lives in @ams/media, DB in apps/web/lib/production.ts.
 */
export interface ScriptBlock {
  scene: string;
  vo: string;
  on_screen: string;
  broll: string;
  duration_s: number;
}

/** Speaking pace, words per second (Bangla VO is a little slower than English). */
export const WPS: Record<string, number> = { bn: 2.2, en: 2.6 };

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

export const totalDuration = (blocks: ScriptBlock[]) => Math.round(blocks.reduce((a, b) => a + (Number(b.duration_s) || 0), 0) * 10) / 10;

/** Warnings: VO too long for its block, total off target by >15%, forbidden words. */
export function scriptWarnings(blocks: ScriptBlock[], lang: string, opts: { targetS?: number; forbidden?: string[] } = {}): string[] {
  const out: string[] = [];
  const wps = WPS[lang] ?? WPS.en!;
  blocks.forEach((b, i) => {
    const need = words(b.vo) / wps;
    if (b.duration_s > 0 && need > b.duration_s * 1.2) out.push(`block ${i + 1}: voice-over needs ~${need.toFixed(1)}s but block is ${b.duration_s}s`);
  });
  const total = totalDuration(blocks);
  if (opts.targetS && Math.abs(total - opts.targetS) > opts.targetS * 0.15) out.push(`total ${total}s vs target ${opts.targetS}s`);
  const text = blocks.map((b) => `${b.vo} ${b.on_screen}`).join(' ').toLowerCase();
  for (const w of opts.forbidden ?? []) if (w.trim() && text.includes(w.trim().toLowerCase())) out.push(`forbidden word: ${w.trim()}`);
  return out;
}

/** Text sent to text-to-speech: VO lines joined with pauses. */
export const voText = (blocks: ScriptBlock[]) => blocks.map((b) => b.vo.trim()).filter(Boolean).join('\n\n');

export type BlockChange = { i: number; kind: 'added' | 'removed' | 'changed' | 'same'; fields: (keyof ScriptBlock)[] };

/** Block-by-block diff between two versions (index aligned). */
export function diffBlocks(a: ScriptBlock[], b: ScriptBlock[]): BlockChange[] {
  const n = Math.max(a.length, b.length);
  const keys: (keyof ScriptBlock)[] = ['scene', 'vo', 'on_screen', 'broll', 'duration_s'];
  const out: BlockChange[] = [];
  for (let i = 0; i < n; i++) {
    const x = a[i], y = b[i];
    if (!x) out.push({ i, kind: 'added', fields: keys });
    else if (!y) out.push({ i, kind: 'removed', fields: keys });
    else {
      const f = keys.filter((k) => String(x[k]).trim() !== String(y[k]).trim());
      out.push({ i, kind: f.length ? 'changed' : 'same', fields: f });
    }
  }
  return out;
}

/* ---------------------------------------------------------------- captions */

export interface Cue {
  start: number;
  end: number;
  text: string;
}

/** Split text into caption lines of at most maxChars, breaking on spaces (Bangla danda too). */
export function splitLines(text: string, maxChars = 42): string[] {
  const parts = text.replace(/\s+/g, ' ').trim().split(/(?<=[।.!?])\s+|\s+/u);
  const out: string[] = [];
  let cur = '';
  for (const w of parts) {
    if (!w) continue;
    if ((cur + ' ' + w).trim().length > maxChars && cur) {
      out.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
    if (/[।.!?]$/u.test(w) && cur.length > maxChars / 2) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Cues timed from script blocks: each block's VO spread over its duration, weighted by length. */
export function cuesFromScript(blocks: ScriptBlock[], maxChars = 42): Cue[] {
  const cues: Cue[] = [];
  let t = 0;
  for (const b of blocks) {
    const d = Math.max(0, Number(b.duration_s) || 0);
    const lines = splitLines(b.vo, maxChars);
    const total = lines.reduce((a, l) => a + l.length, 0) || 1;
    let s = t;
    for (const l of lines) {
      const len = (d * l.length) / total;
      cues.push({ start: round3(s), end: round3(s + len), text: l });
      s += len;
    }
    t += d;
  }
  return cues;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
function stamp(sec: number, sep: ',' | '.') {
  const ms = Math.round(sec * 1000);
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${sep}${pad(ms % 1000, 3)}`;
}

export const toSrt = (cues: Cue[]) => cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');
export const toVtt = (cues: Cue[]) => `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`;

/** Parse SRT back to cues (for editing / burn-in checks). */
export function parseSrt(srt: string): Cue[] {
  const t = (s: string) => {
    const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(s);
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : 0;
  };
  return srt
    .replace(/\r/g, '')
    .split(/\n\n+/)
    .map((blk) => blk.split('\n').filter(Boolean))
    .filter((l) => l.length >= 2 && l.some((x) => x.includes('-->')))
    .map((l) => {
      const i = l.findIndex((x) => x.includes('-->'));
      const [a, b] = l[i]!.split('-->');
      return { start: t(a!), end: t(b!), text: l.slice(i + 1).join('\n') };
    });
}

/* ----------------------------------------------------------------- formats */

export const ASPECTS = {
  '9:16': { w: 1080, h: 1920, label: 'Reels / TikTok / Shorts' },
  '1:1': { w: 1080, h: 1080, label: 'Feed square' },
  '4:5': { w: 1080, h: 1350, label: 'Instagram / Facebook feed' },
  '16:9': { w: 1920, h: 1080, label: 'YouTube / landscape' },
} as const;
export type Aspect = keyof typeof ASPECTS;
export const isAspect = (a: string): a is Aspect => a in ASPECTS;
export type FitMode = 'blur' | 'pad' | 'crop';

/** How a source maps into a target frame: scale for fit (inside) or fill (cover), with offsets. */
export function fitPlan(src: { w: number; h: number }, aspect: Aspect, mode: FitMode) {
  const { w: W, h: H } = ASPECTS[aspect];
  const inside = Math.min(W / src.w, H / src.h);
  const cover = Math.max(W / src.w, H / src.h);
  const s = mode === 'crop' ? cover : inside;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const w = even(src.w * s), h = even(src.h * s);
  return { W, H, w, h, x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), cropped: mode === 'crop' && (w > W || h > H) };
}
