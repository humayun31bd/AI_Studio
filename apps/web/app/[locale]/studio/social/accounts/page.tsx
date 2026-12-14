import { prisma } from '@ams/db';
import { oauthConfigured, tiktokAudited, appUrl } from '@ams/channels';
import { requireActor } from '@/lib/session';
import { loadIntegrations } from '@/lib/integrations';
import { NET_COLOR, NET_LABEL } from '@/components/social/ui';
import { addAccountAction, disconnectAction } from '../actions';

export const dynamic = 'force-dynamic';

/** Connected social accounts per client: OAuth connect, test channel, admin token paste. */
export default async function Accounts({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ client?: string; error?: string; connected?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const [clients, accounts] = await Promise.all([
    prisma.client.findMany({ where: { orgId: actor.orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } }),
    prisma.channelAccount.findMany({ where: { orgId: actor.orgId, status: { not: 'disconnected' } }, orderBy: [{ provider: 'asc' }, { name: 'asc' }] }),
  ]);
  const client = sp.client && clients.some((c) => c.id === sp.client) ? sp.client : clients[0]?.id;
  await loadIntegrations();
  const oc = oauthConfigured();
  const isAdmin = actor.roles.includes('admin');
  const connect = (p: 'meta' | 'google' | 'tiktok', label: string, ok: boolean, envHint: string) =>
    ok && client ? (
      <a className="btn" href={`/api/v1/social/connect/${p}?client=${client}&locale=${locale}`}>{label}</a>
    ) : (
      <span className="btn-ghost cursor-not-allowed opacity-60" title={envHint} aria-disabled="true">{label}</span>
    );

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{T('Connected accounts', 'সংযুক্ত অ্যাকাউন্ট')}</h1>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.connected && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">{T('Account(s) connected.', 'অ্যাকাউন্ট সংযুক্ত হয়েছে।')}</p>}

      <section className="card space-y-3">
        <form className="flex flex-wrap items-end gap-2">
          <label><span className="label">{T('Client', 'ক্লায়েন্ট')}</span>
            <select className="input" name="client" defaultValue={client}>
              {clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}
            </select>
          </label>
          <button className="btn-ghost">OK</button>
        </form>
        <div className="flex flex-wrap gap-2">
          {connect('meta', T('Connect Facebook + Instagram', 'ফেসবুক + ইনস্টাগ্রাম যুক্ত করুন'), oc.meta, 'Admin > Settings: Social')}
          {connect('google', T('Connect YouTube', 'ইউটিউব যুক্ত করুন'), oc.google, 'Admin > Settings: Social')}
          {connect('tiktok', T('Connect TikTok', 'টিকটক যুক্ত করুন'), oc.tiktok, 'Admin > Settings: Social')}
        </div>
        {isAdmin && (!oc.meta || !oc.google || !oc.tiktok) && (
          <p className="text-sm"><a className="text-teal-700 underline" href={`/${locale}/admin/integrations`}>{T('Enter app keys in Admin > Settings: Social', 'অ্যাপ কী দিন: অ্যাডমিন > সেটিংস: সোশ্যাল')} →</a></p>
        )}
        <ul className="text-xs text-slate-600">
          <li>{T('Instagram must be a Business or Creator account linked to a Facebook Page. Personal Facebook profiles cannot be posted to by API.', 'ইনস্টাগ্রাম অবশ্যই বিজনেস/ক্রিয়েটর অ্যাকাউন্ট ও ফেসবুক পেজের সাথে যুক্ত হতে হবে। ব্যক্তিগত ফেসবুক প্রোফাইলে API দিয়ে পোস্ট করা যায় না।')}</li>
          <li>{T('OAuth redirect URIs to register:', 'OAuth রিডাইরেক্ট URI:')} <code className="break-all">{appUrl()}/api/v1/social/callback/meta</code>, <code>…/google</code>, <code>…/tiktok</code></li>
          {!tiktokAudited() && <li>{T('TikTok app not audited yet: posts go out as private (SELF_ONLY). Tick "passed audit" in Admin > Settings: Social after approval.', 'টিকটক অ্যাপ অডিট হয়নি: পোস্ট প্রাইভেট যাবে। অনুমোদনের পর সেটিংসে "অডিট পাস" টিক দিন।')}</li>}
        </ul>
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">{T('Accounts', 'অ্যাকাউন্ট')}</h2>
        {accounts.length === 0 ? (
          <p className="text-sm text-slate-500">{T('No accounts yet. Connect one above, or add a Test channel to try the full flow.', 'এখনও কোনো অ্যাকাউন্ট নেই। উপরে যুক্ত করুন, অথবা পুরো ফ্লো পরীক্ষা করতে টেস্ট চ্যানেল যোগ করুন।')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th>{T('Network', 'নেটওয়ার্ক')}</th><th>{T('Name', 'নাম')}</th><th>{T('Client', 'ক্লায়েন্ট')}</th><th>{T('Status', 'অবস্থা')}</th><th /></tr></thead>
            <tbody>
              {accounts.map((a) => {
                const c = clients.find((x) => x.id === a.clientId);
                return (
                  <tr key={a.id} className="border-t align-top">
                    <td><span className={`badge ${NET_COLOR[a.provider]}`}>{NET_LABEL[a.provider] ?? a.provider}</span></td>
                    <td>{a.name}{a.handle ? <span className="block text-xs text-slate-500">@{a.handle.replace(/^@/, '')}</span> : null}</td>
                    <td>{c ? (bn ? c.nameBn : c.nameEn) : '-'}</td>
                    <td>
                      <span className={`badge ${a.status === 'active' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{a.status}</span>
                      {a.lastError && <span className="block text-xs text-red-700">{a.lastError}</span>}
                    </td>
                    <td><form action={disconnectAction.bind(null, locale, a.id)}><button className="btn-ghost text-xs">{T('Disconnect', 'বিচ্ছিন্ন')}</button></form></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">{T('Add manually', 'ম্যানুয়ালি যোগ করুন')}</h2>
        <form action={addAccountAction.bind(null, locale)} className="grid gap-2 md:grid-cols-3">
          <label><span className="label">{T('Client', 'ক্লায়েন্ট')}</span>
            <select className="input w-full" name="clientId" defaultValue={client} required>
              {clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}
            </select>
          </label>
          <label><span className="label">{T('Network', 'নেটওয়ার্ক')}</span>
            <select className="input w-full" name="provider" defaultValue="test">
              <option value="test">{T('Test channel (publishes nowhere)', 'টেস্ট চ্যানেল (কোথাও প্রকাশ হয় না)')}</option>
              {isAdmin && ['facebook', 'instagram', 'youtube', 'tiktok'].map((p) => <option key={p} value={p}>{NET_LABEL[p]} ({T('paste token', 'টোকেন')})</option>)}
            </select>
          </label>
          <label><span className="label">{T('Display name', 'নাম')}</span><input className="input w-full" name="name" required defaultValue="Test channel" /></label>
          {isAdmin && (
            <>
              <label><span className="label">{T('Page / IG user / channel ID', 'পেজ / IG / চ্যানেল আইডি')}</span><input className="input w-full" name="externalId" /></label>
              <label><span className="label">{T('Access token', 'অ্যাক্সেস টোকেন')}</span><input className="input w-full" name="accessToken" type="password" autoComplete="off" /></label>
              <label><span className="label">{T('Refresh token (YouTube/TikTok)', 'রিফ্রেশ টোকেন')}</span><input className="input w-full" name="refreshToken" type="password" autoComplete="off" /></label>
            </>
          )}
          <div className="md:col-span-3"><button className="btn">{T('Add account', 'অ্যাকাউন্ট যোগ')}</button></div>
          <p className="text-xs text-slate-500 md:col-span-3">{T('Tokens are encrypted (AES-256-GCM, TOKEN_ENC_KEY) before saving and never shown again.', 'টোকেন সংরক্ষণের আগে এনক্রিপ্ট হয় (AES-256-GCM) এবং আর দেখানো হয় না।')}</p>
        </form>
      </section>
    </div>
  );
}
