import { encryptJson, decryptJson } from './crypto';

/**
 * Integration settings editable in Admin > Settings: Social. Stored encrypted in the
 * `integration_settings` table and copied into process.env (DB value wins over .env),
 * so every provider keeps reading process.env at call time.
 */
export interface SettingDef {
  key: string;
  group: 'general' | 'meta' | 'google' | 'tiktok' | 'ai' | 'messaging';
  labelEn: string;
  labelBn: string;
  secret: boolean;
  kind?: 'text' | 'bool';
  placeholder?: string;
  helpEn?: string;
  helpBn?: string;
}

export const SETTING_DEFS: SettingDef[] = [
  { key: 'APP_URL', group: 'general', labelEn: 'Public site URL', labelBn: 'পাবলিক সাইট URL', secret: false, placeholder: 'https://aistudio.arggbd.com', helpEn: 'Used for OAuth redirect URLs and media links Instagram/TikTok download from.', helpBn: 'OAuth রিডাইরেক্ট ও মিডিয়া লিংকে ব্যবহার হয়।' },
  { key: 'META_APP_ID', group: 'meta', labelEn: 'Meta App ID', labelBn: 'মেটা অ্যাপ আইডি', secret: false, placeholder: '1234567890123456' },
  { key: 'META_APP_SECRET', group: 'meta', labelEn: 'Meta App Secret', labelBn: 'মেটা অ্যাপ সিক্রেট', secret: true },
  { key: 'META_GRAPH_VERSION', group: 'meta', labelEn: 'Graph API version', labelBn: 'গ্রাফ API ভার্সন', secret: false, placeholder: 'v23.0' },
  { key: 'GOOGLE_CLIENT_ID', group: 'google', labelEn: 'Google OAuth Client ID', labelBn: 'গুগল ক্লায়েন্ট আইডি', secret: false, placeholder: 'xxxx.apps.googleusercontent.com' },
  { key: 'GOOGLE_CLIENT_SECRET', group: 'google', labelEn: 'Google OAuth Client Secret', labelBn: 'গুগল ক্লায়েন্ট সিক্রেট', secret: true },
  { key: 'TIKTOK_CLIENT_KEY', group: 'tiktok', labelEn: 'TikTok Client Key', labelBn: 'টিকটক ক্লায়েন্ট কী', secret: false },
  { key: 'TIKTOK_CLIENT_SECRET', group: 'tiktok', labelEn: 'TikTok Client Secret', labelBn: 'টিকটক ক্লায়েন্ট সিক্রেট', secret: true },
  { key: 'TIKTOK_AUDITED', group: 'tiktok', labelEn: 'App passed TikTok audit (public posts)', labelBn: 'টিকটক অডিট পাস (পাবলিক পোস্ট)', secret: false, kind: 'bool', helpEn: 'Off = posts are private (SELF_ONLY) as TikTok requires for unaudited apps.', helpBn: 'বন্ধ থাকলে পোস্ট প্রাইভেট থাকবে।' },
  { key: 'OPENROUTER_API_KEY', group: 'ai', labelEn: 'OpenRouter API key (script writer, captions, QA)', labelBn: 'OpenRouter API কী (স্ক্রিপ্ট, ক্যাপশন)', secret: true, helpEn: 'openrouter.ai > Keys. Monthly AI budget still applies.', helpBn: 'openrouter.ai > Keys। মাসিক AI বাজেট প্রযোজ্য।' },
  { key: 'ELEVENLABS_API_KEY', group: 'ai', labelEn: 'ElevenLabs API key (Bangla voice-over, speech-to-text)', labelBn: 'ElevenLabs API কী (বাংলা ভয়েস, সাবটাইটেল)', secret: true },
  { key: 'FAL_KEY', group: 'ai', labelEn: 'fal.ai key (AI images)', labelBn: 'fal.ai কী (AI ছবি)', secret: true },
  { key: 'META_WEBHOOK_VERIFY_TOKEN', group: 'messaging', labelEn: 'Meta webhook verify token (any random text you choose)', labelBn: 'Meta webhook ভেরিফাই টোকেন (নিজের বানানো যেকোনো লেখা)', secret: true, helpEn: 'Used for Facebook, Instagram and WhatsApp webhooks. Webhook payloads are verified with the Meta App Secret.', helpBn: 'ফেসবুক, ইনস্টাগ্রাম ও WhatsApp webhook এর জন্য।' },
  { key: 'WHATSAPP_TOKEN', group: 'messaging', labelEn: 'WhatsApp Cloud API permanent token (system user)', labelBn: 'WhatsApp Cloud API স্থায়ী টোকেন', secret: true },
  { key: 'TELEGRAM_BOT_TOKEN', group: 'messaging', labelEn: 'Telegram bot token (from @BotFather)', labelBn: 'টেলিগ্রাম বট টোকেন (@BotFather)', secret: true },
];

export const SETTING_KEYS = new Set(SETTING_DEFS.map((d) => d.key));

/** Minimal Prisma surface so this package does not depend on @ams/db. */
export interface SettingsStore {
  integrationSetting: {
    findMany(args?: object): Promise<{ key: string; valueEnc: string; updatedAt: Date; updatedBy: string | null }[]>;
  };
}

const envDefault = new Map<string, string | undefined>();
let loadedAt = 0;

/** Copy DB settings into process.env (cached 30s). Call before using any provider. */
export async function applySettings(store: SettingsStore, force = false) {
  if (!force && Date.now() - loadedAt < 30_000) return;
  const rows = await store.integrationSetting.findMany();
  const seen = new Set<string>();
  for (const r of rows) {
    if (!SETTING_KEYS.has(r.key)) continue;
    if (!envDefault.has(r.key)) envDefault.set(r.key, process.env[r.key]);
    try {
      process.env[r.key] = decryptJson<{ v: string }>(r.valueEnc).v;
      seen.add(r.key);
    } catch {
      /* wrong TOKEN_ENC_KEY: keep .env value */
    }
  }
  // a setting removed in the UI falls back to the original .env value
  for (const [k, v] of envDefault) {
    if (seen.has(k)) continue;
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  loadedAt = Date.now();
}

export const encodeSetting = (v: string) => encryptJson({ v });
export const decodeSetting = (enc: string) => decryptJson<{ v: string }>(enc).v;

/** Is TOKEN_ENC_KEY a proper 32-byte key? (it must stay in .env: it encrypts everything else) */
export function keyStatus(): 'ok' | 'missing' | 'invalid' {
  const raw = process.env.TOKEN_ENC_KEY;
  if (!raw) return 'missing';
  const b = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  return b.length === 32 ? 'ok' : 'invalid';
}

/** Show only the end of a secret. */
export const maskSecret = (v: string) => (v.length <= 4 ? '••••' : `••••••${v.slice(-4)}`);

/** Live credential checks that need no user login. */
export async function testIntegration(group: 'meta' | 'google' | 'tiktok' | 'ai'): Promise<{ ok: boolean; message: string }> {
  try {
    if (group === 'ai') {
      const out: string[] = [];
      let ok = true;
      const or = process.env.OPENROUTER_API_KEY;
      if (or) {
        const r = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${or}` } });
        ok &&= r.ok;
        out.push(`OpenRouter ${r.ok ? 'OK' : `HTTP ${r.status}`}`);
      } else out.push('OpenRouter: not set (mock AI)');
      const el = process.env.ELEVENLABS_API_KEY;
      if (el) {
        const r = await fetch('https://api.elevenlabs.io/v1/voices?page_size=1', { headers: { 'xi-api-key': el } });
        ok &&= r.ok;
        out.push(`ElevenLabs ${r.ok ? 'OK' : `HTTP ${r.status}`}`);
      } else out.push('ElevenLabs: not set');
      out.push(`fal: ${process.env.FAL_KEY ? (/^[\w-]+:[\w-]+$/.test(process.env.FAL_KEY) ? 'set' : 'set (unusual format, expected id:secret)') : 'not set'}`);
      return { ok, message: out.join(' · ') };
    }
    if (group === 'meta') {
      const id = process.env.META_APP_ID, secret = process.env.META_APP_SECRET;
      if (!id || !secret) return { ok: false, message: 'App ID and secret are required' };
      const v = process.env.META_GRAPH_VERSION || 'v23.0';
      const r = await fetch(`https://graph.facebook.com/${v}/oauth/access_token?client_id=${encodeURIComponent(id)}&client_secret=${encodeURIComponent(secret)}&grant_type=client_credentials`);
      const j = (await r.json()) as { access_token?: string; error?: { message: string } };
      if (!j.access_token) return { ok: false, message: j.error?.message ?? `HTTP ${r.status}` };
      const app = await fetch(`https://graph.facebook.com/${v}/${encodeURIComponent(id)}?fields=name&access_token=${encodeURIComponent(j.access_token)}`);
      const a = (await app.json()) as { name?: string };
      return { ok: true, message: `Meta app OK${a.name ? `: ${a.name}` : ''}` };
    }
    if (group === 'tiktok') {
      const key = process.env.TIKTOK_CLIENT_KEY, secret = process.env.TIKTOK_CLIENT_SECRET;
      if (!key || !secret) return { ok: false, message: 'Client key and secret are required' };
      const r = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_key: key, client_secret: secret, grant_type: 'client_credentials' }),
      });
      const j = (await r.json()) as { access_token?: string; error?: string; error_description?: string };
      return j.access_token ? { ok: true, message: 'TikTok app OK' } : { ok: false, message: j.error_description || j.error || `HTTP ${r.status}` };
    }
    const id = process.env.GOOGLE_CLIENT_ID ?? process.env.AUTH_GOOGLE_ID, secret = process.env.GOOGLE_CLIENT_SECRET ?? process.env.AUTH_GOOGLE_SECRET;
    if (!id || !secret) return { ok: false, message: 'Client ID and secret are required' };
    // A dummy code: Google answers invalid_grant for a valid client, invalid_client otherwise.
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: id, client_secret: secret, code: 'ams-test', grant_type: 'authorization_code', redirect_uri: 'https://example.com' }),
    });
    const j = (await r.json()) as { error?: string; error_description?: string };
    if (j.error === 'invalid_client' || j.error === 'unauthorized_client') return { ok: false, message: j.error_description || j.error };
    return { ok: true, message: 'Google client OK (full check happens on Connect YouTube)' };
  } catch (e) {
    return { ok: false, message: `Network error: ${(e as Error).message}` };
  }
}
