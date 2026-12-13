import { requireActor } from '@/lib/session';
import { telegramStatus } from '@/lib/inbox';
import { codeAction, notifyAction, unlinkAction } from './actions';

export const dynamic = 'force-dynamic';

/** Studio > Telegram: link your own Telegram to the staff bot. Forwarding notifications is opt-in. */
export default async function Telegram({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const st = await telegramStatus(actor);
  const linked = !!st.link?.chatId;
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">{T('Telegram staff bot', 'টেলিগ্রাম স্টাফ বট')}</h1>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{sp.error}</p>}
      {!st.configured ? (
        <p className="card text-sm">{T('The bot is not set up yet. An admin adds the bot token in Admin › Settings › Inbox + Telegram.', 'বট এখনো সেট হয়নি। অ্যাডমিন Admin › সেটিংস › ইনবক্স + টেলিগ্রামে বট টোকেন দেবেন।')}</p>
      ) : linked ? (
        <section className="card space-y-3 text-sm">
          <p>✓ {T('Linked to', 'যুক্ত')} <b>{st.link?.username ? `@${st.link.username}` : st.link?.chatId}</b></p>
          <p>{T('Commands', 'কমান্ড')}: <code>/inbox</code> {T('open conversations', 'খোলা কথোপকথন')}, <code>/r 2 {T('text', 'লেখা')}</code> {T('reply to #2', '#২ এ উত্তর')}, <code>/notify on|off</code>, <code>/help</code></p>
          <div className="flex flex-wrap items-center gap-2">
            <span>{T('Forward my in-app notifications to Telegram', 'আমার অ্যাপ নোটিফিকেশন টেলিগ্রামে পাঠাও')}: <b>{st.link?.notify ? T('on', 'চালু') : T('off', 'বন্ধ')}</b></span>
            <form action={notifyAction.bind(null, locale, !st.link?.notify)}><button className="btn-ghost">{st.link?.notify ? T('Turn off', 'বন্ধ করুন') : T('Turn on', 'চালু করুন')}</button></form>
            <form action={unlinkAction.bind(null, locale)} className="ml-auto"><button className="btn-ghost text-red-700">{T('Unlink', 'বিচ্ছিন্ন')}</button></form>
          </div>
        </section>
      ) : (
        <section className="card space-y-3 text-sm">
          <ol className="list-decimal space-y-1 pl-5">
            <li>{T('Get a one-time code (valid 30 minutes).', 'একবারের কোড নিন (৩০ মিনিট বৈধ)।')}</li>
            <li>{T('Open the bot in Telegram and send it:', 'টেলিগ্রামে বট খুলে পাঠান:')} <code>/start {sp.code ?? 'CODE'}</code></li>
          </ol>
          {sp.code ? (
            <p className="flex flex-wrap items-center gap-2">
              <code className="rounded bg-slate-100 px-2 py-1 text-lg">/start {sp.code}</code>
              {st.bot && <a className="btn" href={`https://t.me/${st.bot}?start=${sp.code}`} target="_blank" rel="noopener noreferrer">{T('Open', 'খুলুন')} @{st.bot} ↗</a>}
            </p>
          ) : (
            <form action={codeAction.bind(null, locale)}><button className="btn">{T('Get link code', 'লিংক কোড নিন')}</button></form>
          )}
          <p className="text-xs text-slate-500">{T('Notifications are not sent to Telegram unless you turn them on after linking.', 'লিংক করার পর আপনি চালু না করলে টেলিগ্রামে নোটিফিকেশন যাবে না।')}</p>
        </section>
      )}
    </div>
  );
}
