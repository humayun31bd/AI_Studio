import { META_SCOPES, YT_SCOPES, TT_SCOPES, appUrl, oauthConfigured, uploadRoot } from '@ams/channels';
import { requireAdmin } from '../guard';
import { settingsView, keyStatus, SETTING_DEFS } from '@/lib/integrations';
import { saveIntegrationsAction, testIntegrationAction } from './actions';

export const dynamic = 'force-dynamic';

type Group = 'general' | 'meta' | 'google' | 'tiktok' | 'ai' | 'messaging';

/** Admin > Settings: Social. Every key the social module needs, entered in the UI and stored encrypted. */
export default async function Integrations({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ saved?: string; error?: string; test?: string; ok?: string; msg?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  await requireAdmin(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const view = await settingsView();
  const oc = oauthConfigured();
  const ks = keyStatus();
  const base = appUrl();
  const cb = (p: string) => `${base}/api/v1/social/callback/${p}`;

  const GROUPS: { id: Group; title: string; ok?: boolean; where: string; steps: [string, string][]; copy: [string, string][] }[] = [
    {
      id: 'general',
      title: T('General', 'সাধারণ'),
      where: '',
      steps: [],
      copy: [],
    },
    {
      id: 'meta',
      title: 'Facebook + Instagram (Meta)',
      ok: oc.meta,
      where: 'https://developers.facebook.com/apps',
      steps: [
        ['Create an app (type: Business) at developers.facebook.com.', 'developers.facebook.com এ Business টাইপের অ্যাপ তৈরি করুন।'],
        ['Add the product "Facebook Login for Business" and "Instagram Graph API".', '"Facebook Login for Business" ও "Instagram Graph API" প্রোডাক্ট যোগ করুন।'],
        ['Paste the Redirect URI below into "Valid OAuth Redirect URIs".', 'নিচের Redirect URI টি "Valid OAuth Redirect URIs" এ বসান।'],
        ['App settings > Basic: copy App ID and App Secret here.', 'App settings > Basic থেকে App ID ও App Secret এখানে দিন।'],
        ['Request Advanced Access for the permissions below (App Review). Until approved only app admins/testers can connect.', 'নিচের পারমিশনগুলোর জন্য App Review এ Advanced Access চান। অনুমোদনের আগে শুধু অ্যাপ অ্যাডমিন/টেস্টার কানেক্ট করতে পারবে।'],
        ['Instagram must be a Business/Creator account linked to a Facebook Page.', 'ইনস্টাগ্রাম অবশ্যই ফেসবুক পেজের সাথে যুক্ত Business/Creator অ্যাকাউন্ট হতে হবে।'],
      ],
      copy: [
        ['Redirect URI', cb('meta')],
        [T('Permissions', 'পারমিশন'), META_SCOPES.join(', ')],
        [T('Privacy policy URL', 'প্রাইভেসি পলিসি URL'), `${base}/en/privacy`],
        [T('Terms of service URL', 'শর্তাবলি URL'), `${base}/en/terms`],
        [T('Data deletion instructions URL', 'ডেটা মোছার নির্দেশনা URL'), `${base}/en/privacy`],
      ],
    },
    {
      id: 'google',
      title: 'YouTube (Google)',
      ok: oc.google,
      where: 'https://console.cloud.google.com/apis/credentials',
      steps: [
        ['Google Cloud Console: create a project, enable "YouTube Data API v3".', 'Google Cloud Console এ প্রজেক্ট খুলে "YouTube Data API v3" চালু করুন।'],
        ['OAuth consent screen: External, add the scopes below, add test users until verified.', 'OAuth consent screen: External, নিচের scope গুলো যোগ করুন, ভেরিফাই হওয়া পর্যন্ত টেস্ট ইউজার যোগ করুন।'],
        ['Credentials > Create OAuth client ID > Web application. Add the Redirect URI below.', 'Credentials > OAuth client ID > Web application, নিচের Redirect URI যোগ করুন।'],
        ['Copy Client ID and Client Secret here.', 'Client ID ও Client Secret এখানে দিন।'],
        ['Unverified apps upload videos as private only: submit for Google verification + YouTube API audit.', 'ভেরিফাই না হলে ভিডিও প্রাইভেট আপলোড হয়: Google verification ও YouTube API audit জমা দিন।'],
      ],
      copy: [
        ['Redirect URI', cb('google')],
        ['Scopes', YT_SCOPES.join(' ')],
        ['Authorized JavaScript origin', base],
        [T('Privacy policy URL (consent screen)', 'প্রাইভেসি URL'), `${base}/en/privacy`],
      ],
    },
    {
      id: 'tiktok',
      title: 'TikTok',
      ok: oc.tiktok,
      where: 'https://developers.tiktok.com/apps',
      steps: [
        ['developers.tiktok.com: create an app, add products "Login Kit" and "Content Posting API" (Direct Post on).', 'developers.tiktok.com এ অ্যাপ খুলে "Login Kit" ও "Content Posting API" (Direct Post চালু) যোগ করুন।'],
        ['Add the Redirect URI below and verify your domain for the media URL prefix.', 'নিচের Redirect URI দিন এবং মিডিয়া URL এর জন্য ডোমেইন ভেরিফাই করুন।'],
        ['Copy Client Key and Client Secret here.', 'Client Key ও Client Secret এখানে দিন।'],
        ['Submit for review. Until the audit passes, posts are private (SELF_ONLY). Then tick "passed audit".', 'রিভিউ জমা দিন। অডিট পাসের আগে পোস্ট প্রাইভেট থাকবে। পাস হলে "অডিট পাস" টিক দিন।'],
      ],
      copy: [
        ['Redirect URI', cb('tiktok')],
        ['Scopes', TT_SCOPES.join(', ')],
        [T('Domain / URL prefix to verify', 'ভেরিফাই করার ডোমেইন / URL prefix'), `${base}/api/v1/media/`],
        [T('Privacy / Terms URL', 'প্রাইভেসি / শর্তাবলি URL'), `${base}/en/privacy  ${base}/en/terms`],
      ],
    },
    {
      id: 'ai',
      title: T('AI production (scripts, voice, images)', 'AI প্রোডাকশন (স্ক্রিপ্ট, ভয়েস, ছবি)'),
      ok: !!process.env.OPENROUTER_API_KEY,
      where: 'https://openrouter.ai/keys',
      steps: [
        ['OpenRouter: openrouter.ai > Keys > Create key. Without it, AI runs in mock mode.', 'OpenRouter: openrouter.ai > Keys > Create key। না দিলে AI মক মোডে চলে।'],
        ['ElevenLabs: elevenlabs.io > Developers > API keys (needs Text to Speech + Speech to Text access).', 'ElevenLabs: elevenlabs.io > Developers > API keys (TTS + STT অনুমতি)।'],
        ['fal.ai: fal.ai/dashboard/keys, key looks like id:secret.', 'fal.ai: fal.ai/dashboard/keys, কী দেখতে id:secret।'],
        ['Video resize and caption burn-in use the bundled ffmpeg, no key needed.', 'ভিডিও রিসাইজ ও ক্যাপশন বার্ন বান্ডেলড ffmpeg দিয়ে হয়, কী লাগে না।'],
      ],
      copy: [],
    },
    {
      id: 'messaging',
      title: T('Inbox + Telegram bot', 'ইনবক্স + টেলিগ্রাম বট'),
      ok: !!process.env.META_WEBHOOK_VERIFY_TOKEN || !!process.env.TELEGRAM_BOT_TOKEN,
      where: 'https://t.me/BotFather',
      steps: [
        ['Meta webhook: make up any long random verify token, save it here, then use it with the callback URL below in the Meta app > Webhooks.', 'Meta webhook: যেকোনো লম্বা র‍্যান্ডম verify token বানিয়ে এখানে সেভ করুন, তারপর Meta অ্যাপ > Webhooks এ নিচের URL সহ দিন।'],
        ['WhatsApp: Meta app > WhatsApp > API Setup, create a permanent System User token and paste it here. Add numbers in Studio > Inbox > Settings.', 'WhatsApp: Meta অ্যাপ > WhatsApp > API Setup থেকে স্থায়ী System User token এখানে দিন। নম্বর যোগ করুন স্টুডিও > ইনবক্স > সেটিংসে।'],
        ['Telegram: talk to @BotFather, /newbot, paste the token here, save, then press "Telegram" in the test row below to register the webhook.', 'টেলিগ্রাম: @BotFather এ /newbot করে টোকেন এখানে দিন, সেভ করে নিচে "Telegram" টেস্ট চাপুন, webhook রেজিস্টার হবে।'],
      ],
      copy: [
        ['Meta / WhatsApp callback URL', `${base}/api/v1/webhooks/meta`],
        ['Telegram webhook', `${base}/api/v1/webhooks/telegram`],
      ],
    },
  ];

  const field = (key: string) => {
    const d = SETTING_DEFS.find((x) => x.key === key)!;
    const v = view.find((x) => x.key === key)!;
    const src = v.source === 'settings' ? T('saved here', 'এখানে সেভ') : v.source === 'env' ? T('from server .env', 'সার্ভার .env থেকে') : T('not set', 'সেট নেই');
    const id = `f_${key}`;
    if (d.kind === 'bool')
      return (
        <div key={key} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name={`present_${key}`} value="1" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={key} defaultChecked={v.display === '1'} /> {bn ? d.labelBn : d.labelEn}</label>
          <span className="text-xs text-slate-500">({src})</span>
          {d.helpEn && <p className="w-full text-xs text-slate-500">{bn ? d.helpBn : d.helpEn}</p>}
        </div>
      );
    return (
      <div key={key}>
        <label htmlFor={id} className="label">{bn ? d.labelBn : d.labelEn} <code className="text-[10px] text-slate-400">{key}</code></label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={id}
            className="input min-w-0 flex-1 font-mono text-sm"
            name={key}
            type={d.secret ? 'password' : 'text'}
            autoComplete="off"
            spellCheck={false}
            defaultValue={d.secret ? '' : v.display}
            placeholder={d.secret ? (v.display ? `${v.display}  ${T('(leave empty to keep)', '(বদলাতে না চাইলে খালি রাখুন)')}` : T('paste secret', 'সিক্রেট পেস্ট করুন')) : d.placeholder}
          />
          <span className={`badge ${v.source === 'none' ? 'bg-slate-100 text-slate-600' : 'bg-green-100 text-green-800'}`}>{src}</span>
          {v.source === 'settings' && <label className="text-xs"><input type="checkbox" name="clear" value={key} /> {T('remove', 'মুছুন')}</label>}
        </div>
        {d.helpEn && <p className="mt-1 text-xs text-slate-500">{bn ? d.helpBn : d.helpEn}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{T('Settings: Social integrations', 'সেটিংস: সোশ্যাল ইন্টিগ্রেশন')}</h1>
      <p className="text-sm text-slate-600">{T('Everything the social module needs. Values are encrypted in the database and take effect within 30 seconds, no restart needed. Secrets are never shown again after saving.', 'সোশ্যাল মডিউলের সব কী এখানে। ডাটাবেসে এনক্রিপ্ট করে রাখা হয়, ৩০ সেকেন্ডের মধ্যে কার্যকর হয়, রিস্টার্ট লাগে না। সেভের পর সিক্রেট আর দেখানো হয় না।')}</p>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.saved && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">{T(`Saved (${sp.saved} changed).`, `সেভ হয়েছে (${sp.saved}টি পরিবর্তন)।`)}</p>}
      {sp.test && <p role="status" className={`rounded p-3 text-sm ${sp.ok === '1' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700'}`}>{sp.test}: {sp.ok === '1' ? '✓' : '✕'} {sp.msg}</p>}

      <section className={`card text-sm ${ks === 'ok' ? '' : 'border-red-300 bg-red-50'}`}>
        <h2 className="font-semibold">{T('Encryption key', 'এনক্রিপশন কী')} <code className="text-xs">TOKEN_ENC_KEY</code></h2>
        <p>{ks === 'ok' ? T('✓ Set on the server. It encrypts all keys below and account tokens, so it lives only in the server .env file. Do not change it or saved keys and connected accounts stop working.', '✓ সার্ভারে সেট আছে। এটি নিচের সব কী ও অ্যাকাউন্ট টোকেন এনক্রিপ্ট করে, তাই শুধু সার্ভারের .env এ থাকে। বদলালে সেভ করা কী ও সংযুক্ত অ্যাকাউন্ট কাজ করবে না।') : T('✕ Missing or invalid in the server .env. Ask the server admin to set a 32-byte base64 key, then restart.', '✕ সার্ভারের .env এ নেই বা ভুল। ৩২-বাইট base64 কী সেট করে রিস্টার্ট করতে হবে।')}</p>
        <p className="mt-1 text-xs text-slate-500">{T('Upload folder', 'আপলোড ফোল্ডার')}: <code className="break-all">{uploadRoot()}</code></p>
      </section>

      <form action={saveIntegrationsAction.bind(null, locale)} className="space-y-4">
        {GROUPS.map((g) => (
          <section key={g.id} id={g.id} className="card space-y-3" aria-labelledby={`h_${g.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={`h_${g.id}`} className="font-semibold">{g.title}</h2>
              {g.ok !== undefined && <span className={`badge ${g.ok ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{g.ok ? T('configured', 'কনফিগার করা') : T('not configured', 'কনফিগার হয়নি')}</span>}
              {g.where && <a className="ml-auto text-sm text-teal-700 underline" href={g.where} target="_blank" rel="noopener noreferrer">{T('Open developer console', 'ডেভেলপার কনসোল খুলুন')} ↗</a>}
            </div>
            <div className="grid gap-3 md:grid-cols-2">{SETTING_DEFS.filter((d) => d.group === g.id).map((d) => field(d.key))}</div>
            {g.copy.length > 0 && (
              <dl className="grid gap-1 rounded bg-slate-50 p-2 text-xs md:grid-cols-[max-content_1fr]">
                {g.copy.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-semibold text-slate-600">{k}</dt>
                    <dd><input readOnly className="w-full select-all bg-transparent font-mono" value={v} aria-label={k} /></dd>
                  </div>
                ))}
              </dl>
            )}
            {g.steps.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm text-teal-700">{T('Step-by-step setup', 'ধাপে ধাপে সেটআপ')}</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">{g.steps.map(([en, b]) => <li key={en}>{bn ? b : en}</li>)}</ol>
              </details>
            )}
          </section>
        ))}
        <div className="sticky bottom-2 flex justify-end"><button className="btn shadow">{T('Save settings', 'সেটিংস সেভ করুন')}</button></div>
      </form>

      <section className="card flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{T('Test credentials (after saving)', 'ক্রেডেনশিয়াল টেস্ট (সেভের পর)')}:</span>
        {(['meta', 'google', 'tiktok', 'ai', 'telegram'] as const).map((g) => (
          <form key={g} action={testIntegrationAction.bind(null, locale, g)}><button className="btn-ghost">{g === 'meta' ? 'Meta' : g === 'google' ? 'Google' : g === 'tiktok' ? 'TikTok' : g === 'ai' ? 'AI' : 'Telegram'}</button></form>
        ))}
        <span className="text-xs text-slate-500">{T('Connect accounts per client in Studio > Social > Accounts.', 'ক্লায়েন্ট অনুযায়ী অ্যাকাউন্ট যুক্ত করুন: স্টুডিও > সোশ্যাল > অ্যাকাউন্ট।')}</span>
      </section>
    </div>
  );
}
