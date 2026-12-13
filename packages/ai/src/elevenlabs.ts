/** ElevenLabs client: voices, text-to-speech, speech-to-text (captions), sound effects, music, account credits.
 *  Key: ELEVENLABS_API_KEY. Docs: https://elevenlabs.io/docs/api-reference */
const BASE = 'https://api.elevenlabs.io';

export class ElevenLabsError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function key(): string {
  const k = process.env.ELEVENLABS_API_KEY;
  if (!k) throw new ElevenLabsError(503, 'ELEVENLABS_API_KEY is not configured');
  return k;
}

async function call(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const headers: Record<string, string> = { 'xi-api-key': key(), ...(init.headers as Record<string, string>) };
  let body = init.body;
  if (init.json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(init.json); }
  const r = await fetch(BASE + path, { ...init, headers, body });
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = (await r.json()) as { detail?: { message?: string } | string }; msg = typeof j.detail === 'string' ? j.detail : j.detail?.message ?? JSON.stringify(j); } catch { /* keep statusText */ }
    throw new ElevenLabsError(r.status, `ElevenLabs ${r.status}: ${msg}`);
  }
  return r;
}

export const elevenlabsConfigured = () => !!process.env.ELEVENLABS_API_KEY;

export interface Voice { voice_id: string; name: string; category?: string; labels?: Record<string, string>; preview_url?: string }

export async function listVoices(): Promise<Voice[]> {
  const r = await call('/v1/voices');
  const j = (await r.json()) as { voices: Voice[] };
  return j.voices.map(({ voice_id, name, category, labels, preview_url }) => ({ voice_id, name, category, labels, preview_url }));
}

/** eleven_v3 and eleven_multilingual_v2 handle Bangla + English; flash is cheaper/faster. */
export const TTS_MODELS = ['eleven_v3', 'eleven_multilingual_v2', 'eleven_flash_v2_5', 'eleven_turbo_v2_5'] as const;

export async function textToSpeech(opts: { text: string; voiceId: string; modelId?: string; stability?: number; similarity?: number; style?: number; speed?: number; languageCode?: string }): Promise<ArrayBuffer> {
  const r = await call(`/v1/text-to-speech/${encodeURIComponent(opts.voiceId)}?output_format=mp3_44100_128`, {
    method: 'POST',
    json: {
      text: opts.text,
      model_id: opts.modelId ?? 'eleven_multilingual_v2',
      ...(opts.languageCode ? { language_code: opts.languageCode } : {}),
      voice_settings: { stability: opts.stability ?? 0.5, similarity_boost: opts.similarity ?? 0.75, style: opts.style ?? 0, speed: opts.speed ?? 1 },
    },
  });
  return r.arrayBuffer();
}

export async function soundEffect(opts: { text: string; durationSeconds?: number }): Promise<ArrayBuffer> {
  const r = await call('/v1/sound-generation', { method: 'POST', json: { text: opts.text, ...(opts.durationSeconds ? { duration_seconds: opts.durationSeconds } : {}) } });
  return r.arrayBuffer();
}

export async function music(opts: { prompt: string; lengthMs?: number }): Promise<ArrayBuffer> {
  const r = await call('/v1/music', { method: 'POST', json: { prompt: opts.prompt, music_length_ms: opts.lengthMs ?? 30000 } });
  return r.arrayBuffer();
}

export interface SttWord { text: string; start: number; end: number; type?: string; speaker_id?: string }
export interface SttResult { text: string; language_code?: string; words: SttWord[] }

/** Speech-to-text with word timestamps (Scribe). Accepts audio or video files. */
export async function speechToText(file: Blob, filename: string, languageCode?: string): Promise<SttResult> {
  const fd = new FormData();
  fd.append('model_id', 'scribe_v1');
  fd.append('file', file, filename);
  if (languageCode) fd.append('language_code', languageCode);
  const r = await call('/v1/speech-to-text', { method: 'POST', body: fd });
  return (await r.json()) as SttResult;
}

/** Group word timestamps into subtitle cues and render SRT. */
export function toSrt(words: SttWord[], maxChars = 42, maxSec = 4): string {
  const ts = (s: number) => {
    const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
  };
  type Cue = { start: number; end: number; text: string };
  const cues: Cue[] = [];
  let cur: Cue | null = null;
  for (const w of words.filter((x) => x.type !== 'spacing' && x.type !== 'audio_event')) {
    if (cur && (cur.text.length + w.text.length + 1 > maxChars || w.end - cur.start > maxSec)) { cues.push(cur); cur = null; }
    if (cur) { cur.end = w.end; cur.text = `${cur.text} ${w.text}`; } else cur = { start: w.start, end: w.end, text: w.text };
  }
  if (cur) cues.push(cur);
  return cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text.trim()}\n`).join('\n');
}

export async function subscription(): Promise<{ tier: string; character_count: number; character_limit: number; next_character_count_reset_unix?: number }> {
  const r = await call('/v1/user/subscription');
  return (await r.json()) as { tier: string; character_count: number; character_limit: number };
}
