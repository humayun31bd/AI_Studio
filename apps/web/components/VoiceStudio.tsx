'use client';
import { useEffect, useState } from 'react';

type Voice = { voice_id: string; name: string; category?: string; labels?: Record<string, string>; preview_url?: string };
type Info = { configured: boolean; voices: Voice[]; models?: string[]; subscription?: { tier: string; character_count: number; character_limit: number } | null; error?: string };
type Clip = { url: string; label: string };

export default function VoiceStudio({ bn }: { bn: boolean }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [tab, setTab] = useState<'tts' | 'stt' | 'sfx' | 'music'>('tts');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [clips, setClips] = useState<Clip[]>([]);
  const [stt, setStt] = useState<{ text: string; srt: string } | null>(null);
  const L = (en: string, b: string) => (bn ? b : en);

  useEffect(() => { fetch('/api/v1/voice').then((r) => r.json()).then(setInfo).catch((e) => setInfo({ configured: false, voices: [], error: String(e) })); }, []);

  async function gen(body: object, label: string) {
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/v1/voice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json()).error ?? r.statusText);
      const blob = await r.blob();
      setClips((c) => [{ url: URL.createObjectURL(blob), label }, ...c]);
    } catch (e) { setErr(String((e as Error).message)); } finally { setBusy(false); }
  }

  async function transcribe(fd: FormData) {
    setBusy(true); setErr(''); setStt(null);
    try {
      const r = await fetch('/api/v1/voice/stt', { method: 'POST', body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setStt(j);
    } catch (e) { setErr(String((e as Error).message)); } finally { setBusy(false); }
  }

  if (!info) return <p className="card">{L('Loading…', 'লোড হচ্ছে…')}</p>;
  if (!info.configured) return <p className="card text-amber-800">{L('ElevenLabs is not connected. Ask admin to set ELEVENLABS_API_KEY.', 'ElevenLabs সংযুক্ত নয়। অ্যাডমিনকে ELEVENLABS_API_KEY সেট করতে বলুন।')}</p>;
  const sub = info.subscription;
  const num = (f: FormData, k: string) => (f.get(k) ? Number(f.get(k)) : undefined);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['tts', 'stt', 'sfx', 'music'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={tab === t ? 'btn' : 'btn-ghost'}>
            {{ tts: L('Voiceover', 'ভয়েসওভার'), stt: L('Captions / transcript', 'ক্যাপশন / ট্রান্সক্রিপ্ট'), sfx: L('Sound effects', 'সাউন্ড ইফেক্ট'), music: L('Music', 'মিউজিক') }[t]}
          </button>
        ))}
        {sub && <span className="ml-auto badge">{sub.tier} · {sub.character_count.toLocaleString()} / {sub.character_limit.toLocaleString()} {L('credits used', 'ক্রেডিট ব্যবহৃত')}</span>}
      </div>
      {err && <p className="card text-red-700">{err}</p>}

      {tab === 'tts' && (
        <form className="card grid gap-2 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const v = info.voices.find((x) => x.voice_id === f.get('voiceId')); gen({ kind: 'tts', text: f.get('text'), voiceId: f.get('voiceId'), modelId: f.get('modelId'), languageCode: f.get('languageCode') || undefined, stability: num(f, 'stability'), speed: num(f, 'speed') }, `${v?.name ?? 'voice'}: ${String(f.get('text')).slice(0, 40)}`); }}>
          <textarea className="input md:col-span-4" name="text" rows={6} maxLength={5000} required placeholder={L('Script text (Bangla or English)…', 'স্ক্রিপ্ট লিখুন (বাংলা বা ইংরেজি)…')} />
          <select className="input" name="voiceId">{info.voices.map((v) => <option key={v.voice_id} value={v.voice_id}>{v.name}{v.labels?.accent ? ` · ${v.labels.accent}` : ''}{v.labels?.gender ? ` · ${v.labels.gender}` : ''}</option>)}</select>
          <select className="input" name="modelId" defaultValue="eleven_multilingual_v2">{(info.models ?? []).map((m) => <option key={m}>{m}</option>)}</select>
          <select className="input" name="languageCode" defaultValue=""><option value="">{L('Auto language', 'ভাষা স্বয়ংক্রিয়')}</option><option value="bn">বাংলা (bn)</option><option value="en">English (en)</option><option value="hi">Hindi (hi)</option></select>
          <div className="flex gap-2">
            <label className="text-xs">{L('Stability', 'স্থিরতা')}<input className="input" name="stability" type="number" step="0.05" min="0" max="1" defaultValue="0.5" /></label>
            <label className="text-xs">{L('Speed', 'গতি')}<input className="input" name="speed" type="number" step="0.05" min="0.7" max="1.2" defaultValue="1" /></label>
          </div>
          <button className="btn md:col-span-4" disabled={busy}>{busy ? L('Generating…', 'তৈরি হচ্ছে…') : L('Generate voiceover', 'ভয়েসওভার তৈরি করুন')}</button>
        </form>
      )}

      {tab === 'stt' && (
        <form className="card grid gap-2 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); transcribe(new FormData(e.currentTarget)); }}>
          <input className="input md:col-span-2" type="file" name="file" accept="audio/*,video/*" required />
          <select className="input" name="language" defaultValue=""><option value="">{L('Auto detect', 'স্বয়ংক্রিয়')}</option><option value="ben">বাংলা</option><option value="eng">English</option></select>
          <button className="btn md:col-span-3" disabled={busy}>{busy ? L('Transcribing…', 'ট্রান্সক্রাইব হচ্ছে…') : L('Create transcript + SRT captions', 'ট্রান্সক্রিপ্ট + SRT ক্যাপশন তৈরি')}</button>
        </form>
      )}
      {tab === 'stt' && stt && (
        <div className="card space-y-2">
          <p className="whitespace-pre-wrap text-sm">{stt.text}</p>
          <a className="btn" download="captions.srt" href={URL.createObjectURL(new Blob([stt.srt], { type: 'text/plain' }))}>{L('Download SRT', 'SRT ডাউনলোড')}</a>
        </div>
      )}

      {tab === 'sfx' && (
        <form className="card grid gap-2 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); gen({ kind: 'sfx', text: f.get('text'), durationSeconds: num(f, 'dur') }, `SFX: ${f.get('text')}`); }}>
          <input className="input md:col-span-3" name="text" required placeholder={L('e.g. whoosh transition, crowd cheering, rain on tin roof', 'যেমন: whoosh transition, rain on tin roof')} />
          <input className="input" name="dur" type="number" step="0.5" min="0.5" max="22" placeholder={L('Seconds (auto)', 'সেকেন্ড (অটো)')} />
          <button className="btn md:col-span-4" disabled={busy}>{busy ? '…' : L('Generate sound effect', 'সাউন্ড ইফেক্ট তৈরি')}</button>
        </form>
      )}

      {tab === 'music' && (
        <form className="card grid gap-2 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); gen({ kind: 'music', prompt: f.get('prompt'), lengthMs: (num(f, 'sec') ?? 30) * 1000 }, `Music: ${String(f.get('prompt')).slice(0, 40)}`); }}>
          <textarea className="input md:col-span-3" name="prompt" rows={3} required placeholder={L('e.g. upbeat Bangla folk fusion, dhol and flute, for a 30s tea ad', 'যেমন: upbeat Bangla folk fusion, dhol and flute, 30s tea ad')} />
          <input className="input" name="sec" type="number" min="10" max="300" defaultValue={30} />
          <button className="btn md:col-span-4" disabled={busy}>{busy ? L('Composing…', 'তৈরি হচ্ছে…') : L('Generate music', 'মিউজিক তৈরি')}</button>
        </form>
      )}

      {clips.length > 0 && (
        <ul className="space-y-2">
          {clips.map((c) => (
            <li key={c.url} className="card flex flex-wrap items-center gap-3">
              <span className="text-sm">{c.label}</span>
              <audio controls src={c.url} className="ml-auto" />
              <a className="btn-ghost" href={c.url} download={`${c.label.slice(0, 30).replace(/[^\w\u0980-\u09FF-]+/g, '_')}.mp3`}>{L('Download', 'ডাউনলোড')}</a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
