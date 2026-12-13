import Link from 'next/link';
import { prisma } from '@ams/db';
import { appUrl, applySettings } from '@ams/channels';
import { requireActor } from '@/lib/session';
import { isInboxUser } from '@/lib/inbox';
import { deleteTemplateAction, templateAction, whatsappAction } from '../actions';

export const dynamic = 'force-dynamic';

/** Inbox settings: webhook URLs for Meta/WhatsApp, WhatsApp numbers per client, saved replies. */
export default async function InboxSettings({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  if (!isInboxUser(actor)) return <p className="card">{T('No access.', 'অনুমতি নেই।')}</p>;
  await applySettings(prisma).catch(() => null);
  const [clients, accounts, templates] = await Promise.all([
    prisma.client.findMany({ where: { orgId: actor.orgId }, orderBy: { nameEn: 'asc' } }),
    prisma.channelAccount.findMany({ where: { orgId: actor.orgId }, orderBy: [{ provider: 'asc' }, { name: 'asc' }] }),
    prisma.replyTemplate.findMany({ where: { orgId: actor.orgId }, orderBy: { title: 'asc' } }),
  ]);
  const cname = (id: string | null) => {
    const c = clients.find((x) => x.id === id);
    return c ? (bn ? c.nameBn : c.nameEn) : T('all clients', 'সব ক্লায়েন্ট');
  };
  const hook = `${appUrl()}/api/v1/webhooks/meta`;
  const canAdmin = actor.roles.some((r) => r === 'admin' || r === 'account_manager');
  const ready = { secret: !!process.env.META_APP_SECRET, verify: !!process.env.META_WEBHOOK_VERIFY_TOKEN, wa: !!process.env.WHATSAPP_TOKEN };

  return (
    <div className="space-y-4">
      <nav className="text-sm"><Link className="text-teal-700 underline" href={`/${locale}/studio/inbox`}>← {T('Inbox', 'ইনবক্স')}</Link></nav>
      <h1 className="text-xl font-semibold">{T('Inbox settings', 'ইনবক্স সেটিংস')}</h1>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{sp.error}</p>}
      {sp.ok && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{T('Saved.', 'সেভ হয়েছে।')}</p>}

      <section className="card space-y-2 text-sm">
        <h2 className="font-semibold">{T('1. Receive messages (webhooks)', '১. মেসেজ আসা (webhook)')}</h2>
        <p>{T('In the Meta app (developers.facebook.com) add the Webhooks product and subscribe with this URL and your verify token:', 'Meta অ্যাপে (developers.facebook.com) Webhooks যোগ করে এই URL ও আপনার verify token দিয়ে subscribe করুন:')}</p>
        <dl className="grid gap-1 rounded bg-slate-50 p-2 text-xs md:grid-cols-[max-content_1fr]">
          <dt className="font-semibold">Callback URL</dt><dd><input readOnly className="w-full select-all bg-transparent font-mono" value={hook} aria-label="Callback URL" /></dd>
          <dt className="font-semibold">Page fields</dt><dd className="font-mono">feed, messages, message_echoes</dd>
          <dt className="font-semibold">Instagram fields</dt><dd className="font-mono">comments, messages</dd>
          <dt className="font-semibold">WhatsApp fields</dt><dd className="font-mono">messages</dd>
          <dt className="font-semibold">{T('Permissions', 'অনুমতি')}</dt><dd className="font-mono">pages_messaging, pages_manage_engagement, pages_read_user_content, instagram_manage_comments, instagram_manage_messages, whatsapp_business_messaging</dd>
        </dl>
        <ul className="text-xs">
          <li>{ready.secret ? '✓' : '✕'} Meta App Secret {T('(signs every webhook)', '(প্রতিটি webhook যাচাই)')}</li>
          <li>{ready.verify ? '✓' : '✕'} META_WEBHOOK_VERIFY_TOKEN</li>
          <li>{ready.wa ? '✓' : '–'} WHATSAPP_TOKEN {T('(or a token per number below)', '(অথবা নিচে নম্বর অনুযায়ী টোকেন)')}</li>
        </ul>
        {actor.roles.includes('admin') && <Link className="text-teal-700 underline" href={`/${locale}/admin/integrations#messaging`}>{T('Set keys in Admin › Settings', 'Admin › সেটিংসে কী দিন')}</Link>}
        <p className="text-xs text-slate-500">{T('YouTube comments are fetched every 10 minutes from connected channels (no webhook exists). Facebook/Instagram pages are the ones connected in Social › Accounts.', 'YouTube কমেন্ট প্রতি ১০ মিনিটে আনা হয়। ফেসবুক/ইনস্টাগ্রাম পেজ সোশ্যাল › অ্যাকাউন্টে যুক্ত পেজগুলোই।')}</p>
      </section>

      <section className="card space-y-2 text-sm">
        <h2 className="font-semibold">{T('2. Connected accounts', '২. যুক্ত অ্যাকাউন্ট')}</h2>
        <ul className="text-xs">
          {accounts.map((a) => <li key={a.id}><b>{a.provider}</b> {a.name} {a.handle && <span className="text-slate-500">{a.handle}</span>} · {cname(a.clientId)} · <span className={a.status === 'active' ? 'text-green-700' : 'text-red-700'}>{a.status}</span></li>)}
          {!accounts.length && <li className="text-slate-500">{T('None yet.', 'এখনো নেই।')}</li>}
        </ul>
        {canAdmin && (
          <form action={whatsappAction.bind(null, locale)} className="grid gap-2 rounded bg-green-50 p-2 md:grid-cols-2">
            <b className="md:col-span-2">✆ {T('Add a WhatsApp Business number (Cloud API)', 'WhatsApp Business নম্বর যোগ (Cloud API)')}</b>
            <label><span className="label text-xs">{T('Client', 'ক্লায়েন্ট')}</span><select name="clientId" required className="input w-full">{clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}</select></label>
            <label><span className="label text-xs">{T('Display name', 'নাম')}</span><input name="name" required className="input w-full" /></label>
            <label><span className="label text-xs">Phone number ID</span><input name="phoneNumberId" required inputMode="numeric" className="input w-full font-mono" placeholder="1234567890123" /></label>
            <label><span className="label text-xs">{T('Number', 'নম্বর')}</span><input name="number" className="input w-full" placeholder="+8801…" /></label>
            <label className="md:col-span-2"><span className="label text-xs">{T('Access token (optional; empty = global WHATSAPP_TOKEN)', 'টোকেন (ঐচ্ছিক; খালি = সাধারণ WHATSAPP_TOKEN)')}</span><input name="token" type="password" autoComplete="off" className="input w-full font-mono" /></label>
            <p className="text-xs text-slate-600 md:col-span-2">{T('Find the Phone number ID in Meta › WhatsApp › API Setup. Replies are possible within 24 hours of the customer’s last message.', 'Phone number ID পাবেন Meta › WhatsApp › API Setup এ। গ্রাহকের শেষ মেসেজের ২৪ ঘণ্টার মধ্যে উত্তর দেওয়া যায়।')}</p>
            <button className="btn md:col-span-2 md:justify-self-start">{T('Save number', 'নম্বর সেভ')}</button>
          </form>
        )}
      </section>

      <section className="card space-y-2 text-sm">
        <h2 className="font-semibold">{T('3. Saved replies', '৩. সংরক্ষিত উত্তর')}</h2>
        <ul className="space-y-1">
          {templates.map((t) => (
            <li key={t.id} className="flex items-start gap-2 border-b pb-1">
              <div className="min-w-0 flex-1"><b>{t.title}</b> <span className="text-xs text-slate-500">({cname(t.clientId)})</span><p className="whitespace-pre-wrap text-xs">{t.body}</p></div>
              <form action={deleteTemplateAction.bind(null, locale, t.id)}><button className="btn-ghost text-xs" aria-label={T('Delete', 'মুছুন')}>✕</button></form>
            </li>
          ))}
        </ul>
        <form action={templateAction.bind(null, locale)} className="grid gap-2 md:grid-cols-[1fr_1fr]">
          <input name="title" required maxLength={100} className="input" placeholder={T('Title, e.g. Price list', 'শিরোনাম, যেমন: দামের তালিকা')} />
          <select name="clientId" className="input" aria-label={T('Client', 'ক্লায়েন্ট')}><option value="">{T('All clients', 'সব ক্লায়েন্ট')}</option>{clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}</select>
          <textarea name="body" required rows={3} maxLength={4000} className="input md:col-span-2" placeholder={T('Text. {name} is replaced with the customer name.', 'লেখা। {name} গ্রাহকের নাম দিয়ে বদলাবে।')} />
          <button className="btn md:justify-self-start">{T('Add saved reply', 'যোগ করুন')}</button>
        </form>
      </section>
    </div>
  );
}
