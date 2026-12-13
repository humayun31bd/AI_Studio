import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile, copyFile, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { ASPECTS, fitPlan, parseSrt, type Aspect, type Cue, type FitMode } from '@ams/domain';

/**
 * ffmpeg helpers for renders (resize to platform formats, burn captions, probe).
 * Uses the bundled ffmpeg-static binary so the server needs no system install.
 * FFMPEG_PATH overrides it (e.g. a system ffmpeg with more codecs).
 */
const require = createRequire(import.meta.url);
export const ffmpegPath = (): string => process.env.FFMPEG_PATH || (require('ffmpeg-static') as string);
export const FONTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fonts');
export const CAPTION_FONT = 'Noto Sans Bengali';

export class FfmpegError extends Error {}

export function ffmpeg(args: string[], opts: { cwd?: string; timeoutMs?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', ...args], { cwd: opts.cwd, windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => {
      err += d;
      if (err.length > 200_000) err = err.slice(-100_000);
    });
    const t = setTimeout(() => p.kill('SIGKILL'), opts.timeoutMs ?? 30 * 60_000);
    p.on('error', (e) => {
      clearTimeout(t);
      reject(new FfmpegError(`ffmpeg not runnable: ${e.message}`));
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve(err);
      else reject(new FfmpegError(`ffmpeg exit ${code}: ${err.split('\n').filter(Boolean).slice(-4).join(' | ')}`));
    });
  });
}

export interface Probe {
  w: number;
  h: number;
  durationS: number | null;
  hasAudio: boolean;
  isVideo: boolean;
}

/** Read size/duration from ffmpeg's banner (no ffprobe in ffmpeg-static). */
export async function probe(file: string): Promise<Probe> {
  const out = await ffmpeg(['-i', file, '-f', 'null', '-t', '0', '-']).catch((e: Error) => e.message);
  const v = /Stream #[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})/.exec(out);
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(out);
  if (!v) throw new FfmpegError('no video/image stream found');
  return {
    w: Number(v[1]),
    h: Number(v[2]),
    durationS: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null,
    hasAudio: /Stream #[^\n]*Audio:/.test(out),
    isVideo: !!d && !/Video: (mjpeg|png|webp|bmp)/.test(out),
  };
}

/** Filter graph for one aspect: blur background, black pad, or crop to fill. */
export function resizeFilter(src: { w: number; h: number }, aspect: Aspect, mode: FitMode): string {
  const p = fitPlan(src, aspect, mode);
  if (mode === 'crop') return `[0:v]scale=${p.w}:${p.h},crop=${p.W}:${p.H},setsar=1[out]`;
  if (mode === 'pad') return `[0:v]scale=${p.w}:${p.h},pad=${p.W}:${p.H}:${p.x}:${p.y}:black,setsar=1[out]`;
  const c = fitPlan(src, aspect, 'crop');
  return `[0:v]split[a][b];[a]scale=${c.w}:${c.h},crop=${p.W}:${p.H},boxblur=30:3[bg];[b]scale=${p.w}:${p.h}[fg];[bg][fg]overlay=${p.x}:${p.y},setsar=1[out]`;
}

const videoOut = (hasAudio: boolean) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...(hasAudio ? ['-c:a', 'aac', '-b:a', '160k'] : ['-an'])];

/** Resize a video or image to a platform aspect. Returns the output path (in outDir). */
export async function resize(input: string, outDir: string, aspect: Aspect, mode: FitMode): Promise<{ path: string; mime: string }> {
  const info = await probe(input);
  const out = path.join(outDir, `${aspect.replace(':', 'x')}-${mode}.${info.isVideo ? 'mp4' : 'jpg'}`);
  const args = ['-y', '-i', input, '-filter_complex', resizeFilter(info, aspect, mode), '-map', '[out]'];
  if (info.isVideo) await ffmpeg([...args, ...(info.hasAudio ? ['-map', '0:a?'] : []), ...videoOut(info.hasAudio), out]);
  else await ffmpeg([...args, '-frames:v', '1', '-q:v', '2', out]);
  return { path: out, mime: info.isVideo ? 'video/mp4' : 'image/jpeg' };
}

/** ASS subtitle file (white text, black outline, bottom centre) sized to the video. */
export function toAss(cues: Cue[], v: { w: number; h: number }, style: { fontSize?: number; bottomMargin?: number } = {}) {
  const size = style.fontSize ?? Math.round(Math.min(v.w, v.h) / 12);
  const t = (s: number) => {
    const cs = Math.round(s * 100);
    return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
  };
  const esc = (s: string) => s.replace(/[{}]/g, '').replace(/\r?\n/g, '\\N');
  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${v.w}`, `PlayResY: ${v.h}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${CAPTION_FONT},${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(size / 14))},0,2,${Math.round(v.w / 20)},${Math.round(v.w / 20)},${style.bottomMargin ?? Math.round(v.h / 10)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...cues.map((c) => `Dialogue: 0,${t(c.start)},${t(c.end)},Default,,0,0,0,,${esc(c.text)}`),
    '',
  ].join('\n');
}

/**
 * Burn SRT captions with a Bangla-capable font (libass + harfbuzz shaping). Runs inside a temp
 * dir with relative names so no filter path escaping is needed on Windows or Linux.
 */
export async function burnCaptions(input: string, srt: string, outFile: string, style: { fontSize?: number; bottomMargin?: number } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ams-burn-'));
  try {
    await mkdir(path.join(dir, 'fonts'));
    for (const f of await readdir(FONTS_DIR)) if (/\.(ttf|otf)$/i.test(f)) await copyFile(path.join(FONTS_DIR, f), path.join(dir, 'fonts', f));
    const info = await probe(input);
    await writeFile(path.join(dir, 'subs.ass'), toAss(parseSrt(srt), info, style), 'utf8');
    await ffmpeg(['-y', '-i', input, '-vf', 'ass=subs.ass:fontsdir=fonts:shaping=complex', ...videoOut(info.hasAudio), outFile], { cwd: dir });
    return { path: outFile, mime: 'video/mp4' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Synthetic test video (colour bars + tone) for tests and smoke checks. */
export async function makeTestVideo(out: string, opts: { w?: number; h?: number; seconds?: number; plain?: boolean } = {}) {
  const w = opts.w ?? 1280, h = opts.h ?? 720, s = opts.seconds ?? 3;
  const v = opts.plain ? `color=c=0x336699:size=${w}x${h}:rate=25` : `testsrc=size=${w}x${h}:rate=25`;
  await ffmpeg(['-y', '-f', 'lavfi', '-i', v, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', String(s), ...videoOut(true), '-shortest', out]);
  return out;
}

/** Mux a voice-over track onto a video (replacing its audio). */
export async function muxAudio(video: string, audio: string, outFile: string) {
  await ffmpeg(['-y', '-i', video, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', outFile]);
  return { path: outFile, mime: 'video/mp4' };
}

export { ASPECTS };
