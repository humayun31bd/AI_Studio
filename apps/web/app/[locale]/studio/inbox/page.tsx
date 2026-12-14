import Link from 'next/link';
import { prisma } from '@ams/db';
import { REPLY_LIMIT, type InboxProvider } from '@ams/domain';
import { requireActor } from '@/lib/session';
import { isInboxUser, listThreads, loadThread } from '@/lib/inbox';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ReplyBox } from '@/components/inbox/ReplyBox';
import { aiReplyAction, assignAction, noteAction, replyAction, retryAction, simulateAction, statusAction } from './actions';

export const dynamic = 'force-dynamic';

const ICON: Record<string, string> = { facebook: 'f', instagram: '◎', youtube: '▶', whatsapp: '✆', test: '🧪' };
const ago = (d: Date, bn: boolean) => {
  const m = Math.round((Date.now() - d.getTime()) / 60_000);
  if (m < 60) return bn ? `${m} মি.` : `${m}m`;
  if (m < 1440) return bn ? `${Math.round(m / 60)} ঘ.` : `${Math.round(m / 60)}h`;
  return d.toISOString().slice(0, 10);
};

/** Studio > Inbox: every comment, DM and WhatsApp chat in one list, reply from here. */
export default async function Inbox({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  if (!isInboxUser(actor)) return <p className="card">{T('You do not have access to the inbox.', 'ইনবক্সে আপনার অনুমতি নেই।')}</p>;

  const filter = { status: sp.status ?? 'open', mine: sp.view === 'mine', unassigned: sp.view === 'unassigned', clientId: sp.client, provider: sp.net, q: sp.q };
  const qs = new URLSearchParams(Object.entries({ status: sp.status, view: sp.view, client: sp.client, net: sp.net, q: sp.q }).filter(([, v]) => v) as [string, string][]).toString();
  const [{ threads, counts, mine }, clients, staff, testAccs] = await Promise.all([
    listThreads(actor, filter),
    prisma.client.findMany({ where: { orgId: actor.orgId }, orderBy: { nameEn: 'asc' } }),
    prisma.user.findMany({ where: { orgId: actor.orgId, clientId: null, deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.channelAccount.findMany({ where: { orgId: actor.orgId, provider: 'test', status: 'active' }, select: { id: true, name: true } }),
  ]);
  const open = sp.t ? await loadThread(actor, sp.t) : null;
  const cname = (id: string | null) => {
    const c = clients.find((x) => x.id === id);
    return c ? (bn ? c.nameBn : c.nameEn) : '';
  };
  const uname = (id: string | null) => staff.find((u) => u.id === id)?.name ?? '';
  const href = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(extra)) (v ? p.set(k, v) : p.delete(k));
    return `/${locale}/studio/inbox?${p.toString()}`;
  };
  const pending = open?.thread.messages.some((m) => m.status === 'queued') || (sp.ok === 'ai' && !open?.thread.aiDraft);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{T('Inbox', 'ইনবক্স')}</h1>
        {(['open', 'pending', 'closed'] as const).map((s) => (
          <Link key={s} href={href({ status: s, t: undefined })} className={`badge ${filter.status === s ? 'bg-teal-700 text-white' : ''}`}>
            {s === 'open' ? T('Open', 'খোলা') : s === 'pending' ? T('Waiting', 'অপেক্ষায়') : T('Closed', 'বন্ধ')} {counts[s] ?? 0}
          </Link>
        ))}
        <Link href={href({ view: sp.view === 'mine' ? undefined : 'mine', t: undefined })} className={`badge ${sp.view === 'mine' ? 'bg-teal-700 text-white' : ''}`}>{T('Mine', 'আমার')} {mine}</Link>
        <Link href={href({ view: sp.view === 'unassigned' ? undefined : 'unassigned', t: undefined })} className={`badge ${sp.view === 'unassigned' ? 'bg-teal-700 text-white' : ''}`}>{T('Unassigned', 'কাউকে দেওয়া হয়নি')}</Link>
        <AutoRefresh seconds={pending ? 4 : 20} label={T('live', 'লাইভ')} />
        <Link className="ml-auto text-sm text-teal-700 underline" href={`/${locale}/studio/inbox/settings`}>{T('Inbox settings', 'ইনবক্স সেটিংস')}</Link>
      </div>
      <form className="grid grid-cols-[1fr_1fr_auto] gap-2 text-sm md:flex md:flex-wrap" action={`/${locale}/studio/inbox`}>
        <input type="hidden" name="status" value={filter.status} />
        {sp.view && <input type="hidden" name="view" value={sp.view} />}
        <input name="q" defaultValue={sp.q} className="input col-span-3 md:w-64" placeholder={T('Search name or text', 'নাম বা লেখা খুঁজুন')} />
        <select name="client" defaultValue={sp.client ?? ''} className="input min-w-0 md:w-auto" aria-label={T('Client', 'ক্লায়েন্ট')}>
          <option value="">{T('All clients', 'সব ক্লায়েন্ট')}</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}
        </select>
        <select name="net" defaultValue={sp.net ?? ''} className="input min-w-0 md:w-auto" aria-label={T('Network', 'নেটওয়ার্ক')}>
          <option value="">{T('All networks', 'সব নেটওয়ার্ক')}</option>
          {['facebook', 'instagram', 'youtube', 'whatsapp', 'test'].map((n) => <option key={n}>{n}</option>)}
        </select>
        <button className="btn-ghost">{T('Filter', 'ফিল্টার')}</button>
      </form>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{sp.error}</p>}

      <div className="grid gap-3 lg:grid-cols-[minmax(280px,380px)_1fr]">
        <ul className="max-h-[75vh] space-y-1 overflow-y-auto" aria-label={T('Conversations', 'কথোপকথন')}>
          {threads.map((t) => (
            <li key={t.id}>
              <Link href={href({ t: t.id })} className={`block rounded border p-2 text-sm hover:bg-slate-50 ${t.id === sp.t ? 'border-teal-600 bg-teal-50' : 'border-slate-200 bg-white'}`}>
                <span className="flex items-center gap-1">
                  <span className="w-5 text-center font-bold text-slate-500" title={t.provider}>{ICON[t.provider] ?? '?'}</span>
                  <b className="truncate">{t.contactName ?? t.contactHandle ?? T('Unknown', 'অজানা')}</b>
                  {t.unread > 0 && <span className="badge bg-blue-600 text-white">{t.unread}</span>}
                  {t.priority === 'high' && <span className="badge bg-red-100 text-red-800">!</span>}
                  {t.sla?.breached && <span className="badge bg-red-600 text-white" title="SLA">SLA</span>}
                  <span className="ml-auto text-xs text-slate-500">{ago(t.lastMessageAt, bn)}</span>
                </span>
                <span className="block truncate text-xs text-slate-600">{t.kind === 'comment' ? '💬 ' : ''}{t.preview}</span>
                <span className="block text-[11px] text-slate-400">{cname(t.clientId)}{t.assigneeId ? ` · ${uname(t.assigneeId)}` : ''}{t.tags.length ? ` · ${t.tags.join(', ')}` : ''}</span>
              </Link>
            </li>
          ))}
          {!threads.length && <li className="card text-sm text-slate-500">{T('Nothing here.', 'কিছু নেই।')}</li>}
        </ul>

        <section className="card min-h-[50vh] space-y-3" aria-label={T('Conversation', 'কথোপকথন')}>
          {!open ? (
            <div className="space-y-3 text-sm text-slate-500">
              <p>{T('Pick a conversation.', 'একটি কথোপকথন বেছে নিন।')}</p>
              {testAccs.length > 0 && (
                <form action={simulateAction.bind(null, locale)} className="space-y-1 rounded bg-slate-50 p-2">
                  <b>🧪 {T('Try it: simulate an incoming message on a test account', 'চেষ্টা করুন: টেস্ট অ্যাকাউন্টে আসা মেসেজ')}</b>
                  <div className="flex flex-wrap gap-1">
                    <select name="accountId" className="input" aria-label="account">{testAccs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                    <select name="kind" className="input" aria-label="kind"><option value="dm">DM</option><option value="comment">comment</option></select>
                    <input name="name" className="input" defaultValue="রহিম" aria-label={T('Name', 'নাম')} />
                  </div>
                  <input name="text" className="input w-full" defaultValue="দাম কত? ডেলিভারি কবে পাবো?" aria-label={T('Text', 'লেখা')} />
                  <button className="btn-ghost">{T('Simulate', 'পাঠান')}</button>
                </form>
              )}
            </div>
          ) : (
            <>
              <header className="flex flex-wrap items-center gap-2 border-b pb-2">
                <span className="font-bold">{ICON[open.thread.provider]}</span>
                <h2 className="font-semibold">{open.thread.contactName ?? open.thread.contactHandle ?? T('Unknown', 'অজানা')}</h2>
                {open.thread.contactHandle && <span className="text-xs text-slate-500">{open.thread.contactHandle}</span>}
                <span className="badge">{open.thread.kind === 'comment' ? T('comment', 'কমেন্ট') : T('message', 'মেসেজ')}</span>
                <span className="badge">{open.account?.name}</span>
                {open.thread.clientId && <span className="badge">{cname(open.thread.clientId)}</span>}
                <span className={`badge ${open.thread.status === 'open' ? 'bg-blue-100 text-blue-800' : open.thread.status === 'closed' ? '' : 'bg-amber-100 text-amber-800'}`}>{open.thread.status}</span>
                {open.window.closesAt && <span className={`badge ${open.window.open ? '' : 'bg-red-100 text-red-800'}`}>{open.window.open ? `${T('reply window until', 'উত্তর দেওয়া যাবে')} ${open.window.closesAt.toISOString().slice(11, 16)} UTC` : T('24h window closed', '২৪ ঘণ্টা পার হয়েছে')}</span>}
                <span className="ml-auto flex gap-1">
                  {open.thread.status !== 'closed' ? (
                    <form action={statusAction.bind(null, locale, open.thread.id, 'closed')}><input type="hidden" name="qs" value={qs} /><button className="btn-ghost text-xs">✓ {T('Close', 'বন্ধ')}</button></form>
                  ) : (
                    <form action={statusAction.bind(null, locale, open.thread.id, 'open')}><input type="hidden" name="qs" value={qs} /><button className="btn-ghost text-xs">{T('Reopen', 'খুলুন')}</button></form>
                  )}
                </span>
              </header>
              <form action={assignAction.bind(null, locale, open.thread.id)} className="flex items-center gap-1 text-xs">
                <input type="hidden" name="qs" value={qs} />
                <label>{T('Assigned to', 'দায়িত্বে')}{' '}
                  <select name="userId" defaultValue={open.thread.assigneeId ?? ''} className="input py-0.5">
                    <option value="">-</option>
                    {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </label>
                <button className="btn-ghost text-xs">{T('Save', 'সেভ')}</button>
              </form>

              <ol className="max-h-[50vh] space-y-2 overflow-y-auto">
                {open.thread.messages.map((m) => (
                  <li key={m.id} className={`max-w-[85%] rounded-lg p-2 text-sm ${m.direction === 'in' ? 'bg-slate-100' : m.direction === 'note' ? 'mx-auto border border-dashed border-amber-400 bg-amber-50' : 'ml-auto bg-teal-50'}`}>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {m.direction === 'note' ? `📝 ${T('internal note', 'ভেতরের নোট')} · ${uname(m.authorId)}` : m.direction === 'out' ? uname(m.authorId) || T('brand', 'ব্র্যান্ড') : ''}
                      {' '}{m.at.toISOString().slice(0, 16).replace('T', ' ')}
                      {m.aiDrafted && ' · AI'}
                      {m.direction === 'out' && <span className={m.status === 'failed' ? 'font-semibold text-red-700' : ''}> · {m.status}{m.error ? `: ${m.error}` : ''}</span>}
                    </p>
                    {m.status === 'failed' && <form action={retryAction.bind(null, locale, open.thread.id, m.id)}><input type="hidden" name="qs" value={qs} /><button className="text-xs text-teal-700 underline">{T('Retry', 'আবার চেষ্টা')}</button></form>}
                  </li>
                ))}
              </ol>

              <form action={replyAction.bind(null, locale, open.thread.id)}>
                <input type="hidden" name="qs" value={qs} />
                <ReplyBox key={open.thread.aiDraft ?? 'none'} bn={bn} limit={REPLY_LIMIT[open.thread.provider as InboxProvider] ?? 2000} aiDraft={open.thread.aiDraft} templates={open.templates.map((t) => ({ id: t.id, title: t.title, body: t.body }))} disabled={!open.window.open || open.account?.status === 'disconnected'} contactName={open.thread.contactName} />
              </form>
              <div className="flex flex-wrap gap-2">
                <form action={aiReplyAction.bind(null, locale, open.thread.id)}><input type="hidden" name="qs" value={qs} /><button className="btn-ghost text-sm">✨ {T('Suggest reply (AI)', 'উত্তরের পরামর্শ (AI)')}</button></form>
                <form action={noteAction.bind(null, locale, open.thread.id)} className="flex min-w-0 flex-1 gap-1">
                  <input type="hidden" name="qs" value={qs} />
                  <input name="text" className="input min-w-0 flex-1 text-sm" placeholder={T('Internal note (not sent)', 'ভেতরের নোট (পাঠানো হয় না)')} />
                  <button className="btn-ghost text-sm">📝</button>
                </form>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
