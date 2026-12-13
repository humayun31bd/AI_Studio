import { prisma } from '@ams/db';
import { POST_EDITABLE, type PostState } from '@ams/domain';
import type { SessionActor } from '@/lib/session';
import type { PostMedia, TargetCaption } from '@/lib/social';
import { CaptionBox } from './CaptionBox';
import { NET_COLOR, NET_LABEL, dhakaInput } from './ui';
import { savePostAction } from '@/app/[locale]/studio/social/actions';

type Post = Awaited<ReturnType<typeof import('@/lib/social').loadPost>>;

/** Composer: write once, pick accounts, optional per-network caption, media upload to the host disk. */
export async function PostEditor({ locale, actor, post, clientId, date, suggested }: { locale: string; actor: SessionActor; post: Post | null; clientId?: string; date?: string; suggested?: Date }) {
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const clients = await prisma.client.findMany({ where: { orgId: actor.orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } });
  const cid = post?.clientId ?? (clientId && clients.some((c) => c.id === clientId) ? clientId : clients[0]?.id);
  const accounts = cid ? await prisma.channelAccount.findMany({ where: { orgId: actor.orgId, clientId: cid, status: { not: 'disconnected' } }, orderBy: [{ provider: 'asc' }, { name: 'asc' }] }) : [];
  const editable = !post || POST_EDITABLE.includes(post.status as PostState);
  const selected = new Set(post?.publications.map((p) => p.channelAccountId) ?? []);
  const override = (accId: string) => ((post?.publications.find((p) => p.channelAccountId === accId)?.caption ?? {}) as TargetCaption).text ?? '';
  const media = (post?.media ?? []) as unknown as PostMedia[];
  const defaultAt = post?.scheduledAt ? dhakaInput(post.scheduledAt) : date ? `${date}T21:00` : suggested ? dhakaInput(suggested) : '';

  if (!post && !clients.length) return <p className="card text-slate-500">{T('Add a client first (Admin > Clients).', 'আগে একটি ক্লায়েন্ট যোগ করুন।')}</p>;

  return (
    <form action={savePostAction.bind(null, locale, post?.id ?? null)} encType="multipart/form-data" className="card space-y-3">
      {!editable && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">{T('This post is approved and locked. Use "Reopen" to edit; it will need approval again.', 'পোস্টটি অনুমোদিত ও লক করা। সম্পাদনার জন্য "আবার খুলুন" ব্যবহার করুন; আবার অনুমোদন লাগবে।')}</p>}
      <fieldset disabled={!editable} className="space-y-3">
        <div className="grid gap-2 md:grid-cols-3">
          <label><span className="label">{T('Client', 'ক্লায়েন্ট')}</span>
            {post ? (
              <>
                <input type="hidden" name="clientId" value={cid} />
                <span className="input block bg-slate-50">{(() => { const c = clients.find((x) => x.id === cid); return c ? (bn ? c.nameBn : c.nameEn) : ''; })()}</span>
              </>
            ) : (
              <select className="input w-full" name="clientId" defaultValue={cid} required>
                {clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}
              </select>
            )}
          </label>
          <label className="md:col-span-2"><span className="label">{T('Internal name', 'অভ্যন্তরীণ নাম')}</span><input className="input w-full" name="name" required maxLength={200} defaultValue={post?.name ?? ''} placeholder={T('e.g. Eid offer reel 1', 'যেমন: ঈদ অফার রিল ১')} /></label>
        </div>

        {!post && <p className="text-xs text-slate-500">{T('Accounts are filtered by client. Change client, save as draft, then pick accounts.', 'অ্যাকাউন্ট ক্লায়েন্ট অনুযায়ী দেখায়। ক্লায়েন্ট বদলালে আগে খসড়া সেভ করুন।')}</p>}
        <fieldset>
          <legend className="label">{T('Publish to', 'যেখানে প্রকাশ হবে')}</legend>
          {accounts.length === 0 ? (
            <p className="text-sm text-slate-500">{T('This client has no connected accounts yet (Social > Accounts).', 'এই ক্লায়েন্টের কোনো অ্যাকাউন্ট যুক্ত নেই।')}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {accounts.map((a) => (
                <label key={a.id} className={`flex items-center gap-1 rounded border px-2 py-1 text-sm ${a.status !== 'active' ? 'border-red-300' : 'border-slate-200'}`}>
                  <input type="checkbox" name="accountIds" value={a.id} defaultChecked={selected.has(a.id)} />
                  <span className={`badge ${NET_COLOR[a.provider]}`}>{NET_LABEL[a.provider]}</span> {a.name}
                  {a.status !== 'active' && <span className="text-xs text-red-700">({a.status})</span>}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <CaptionBox name="text" label={T('Caption (Bangla / English)', 'ক্যাপশন (বাংলা / ইংরেজি)')} defaultValue={post?.text} disabled={!editable} />

        <div className="grid gap-2 md:grid-cols-3">
          <label><span className="label">{T('YouTube title', 'ইউটিউব শিরোনাম')}</span><input className="input w-full" name="ytTitle" maxLength={200} defaultValue={post?.ytTitle ?? ''} /></label>
          <label><span className="label">{T('First comment (FB/IG)', 'প্রথম কমেন্ট (FB/IG)')}</span><input className="input w-full" name="firstComment" maxLength={2200} defaultValue={post?.firstComment ?? ''} /></label>
          <label><span className="label">{T('Campaign tag', 'ক্যাম্পেইন ট্যাগ')}</span><input className="input w-full" name="campaign" maxLength={80} defaultValue={post?.campaign ?? ''} /></label>
        </div>

        {accounts.some((a) => selected.has(a.id)) && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">{T('Different caption per account (optional)', 'অ্যাকাউন্ট অনুযায়ী আলাদা ক্যাপশন (ঐচ্ছিক)')}</summary>
            <div className="mt-2 space-y-2">
              {accounts.filter((a) => selected.has(a.id)).map((a) => (
                <label key={a.id} className="block"><span className="label">{NET_LABEL[a.provider]} · {a.name}</span>
                  <textarea className="input w-full" name={`override_${a.id}`} rows={3} defaultValue={override(a.id)} placeholder={T('Empty = use the main caption', 'খালি = মূল ক্যাপশন')} />
                </label>
              ))}
            </div>
          </details>
        )}

        <fieldset className="space-y-2">
          <legend className="label">{T('Media (images or video, stored on our server)', 'মিডিয়া (ছবি বা ভিডিও, আমাদের সার্ভারে)')}</legend>
          {media.length > 0 && (
            <ul className="space-y-1 text-sm">
              {media.map((m) => (
                <li key={m.key} className="flex flex-wrap items-center gap-2">
                  <span className="badge">{m.mediaType}</span>
                  <a className="text-teal-700 underline" href={`/api/v1/files/${m.key.split('/').map(encodeURIComponent).join('/')}`}>{m.name}</a>
                  <span className="text-xs text-slate-500">{Math.round(m.size / 1024)} KB</span>
                  {m.mediaType === 'video' && (
                    <label className="text-xs">{T('Length (s)', 'দৈর্ঘ্য (সে)')} <input className="input w-20" name={`dur_${m.key}`} inputMode="numeric" defaultValue={m.durationS ?? ''} /></label>
                  )}
                  <label className="text-xs"><input type="checkbox" name="removeMedia" value={m.key} /> {T('remove', 'বাদ')}</label>
                </li>
              ))}
            </ul>
          )}
          <input className="input w-full" type="file" name="files" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" />
          <p className="text-xs text-slate-500">{T('Instagram needs JPEG images. Enter video length so reel/TikTok limits can be checked.', 'ইনস্টাগ্রামে JPEG ছবি লাগে। রিল/টিকটক সীমা যাচাইয়ে ভিডিওর দৈর্ঘ্য দিন।')}</p>
        </fieldset>

        <div className="grid gap-2 md:grid-cols-3">
          <label><span className="label">{T('Planned time (Dhaka)', 'পরিকল্পিত সময় (ঢাকা)')}</span><input className="input w-full" type="datetime-local" name="scheduledAt" defaultValue={defaultAt} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="needsClientApproval" defaultChecked={post?.needsClientApproval ?? true} /> {T('Client must approve', 'ক্লায়েন্টের অনুমোদন লাগবে')}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="aiGenerated" defaultChecked={post?.aiGenerated ?? false} /> {T('Contains AI-generated media (label it)', 'AI তৈরি মিডিয়া আছে (লেবেল দিন)')}</label>
        </div>
        {suggested && !post?.scheduledAt && <p className="text-xs text-teal-700">{T('Suggested best time', 'প্রস্তাবিত সেরা সময়')}: {dhakaInput(suggested).replace('T', ' ')}</p>}

        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" name="then" value="save">{T('Save draft', 'খসড়া সেভ')}</button>
          <button className="btn" name="then" value="submit">{T('Save and send for approval', 'সেভ করে অনুমোদনে পাঠান')}</button>
        </div>
      </fieldset>
    </form>
  );
}
