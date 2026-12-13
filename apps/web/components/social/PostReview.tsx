import { allowedEvents, postMachine, type PostEvent, type PostState } from '@ams/domain';
import { prisma } from '@ams/db';
import { signMediaKey } from '@ams/channels';
import type { SessionActor } from '@/lib/session';
import { evaluate, captionFor, suggestSlot, type PostMedia } from '@/lib/social';
import { postEventAction } from '@/app/[locale]/studio/social/actions';
import { NET_COLOR, NET_LABEL, STATUS_COLOR, statusText, dhakaInput } from './ui';

type Post = NonNullable<Awaited<ReturnType<typeof import('@/lib/social').loadPost>>>;

const EVENT_LABEL: Partial<Record<PostEvent, [string, string]>> = {
  submit: ['Send for approval', 'অনুমোদনে পাঠান'],
  approve: ['Approve', 'অনুমোদন'],
  client_approve: ['Approve', 'অনুমোদন দিন'],
  request_changes: ['Request changes', 'পরিবর্তন চান'],
  reopen: ['Reopen to edit', 'আবার খুলুন'],
  schedule: ['Schedule', 'সিডিউল করুন'],
  unschedule: ['Unschedule', 'সিডিউল বাতিল'],
  retry: ['Retry failed', 'আবার চেষ্টা'],
};

/** Previews, rule checks, approval/schedule buttons, per-account publish status. Used by studio and portal. */
export async function PostReview({ locale, actor, post, area }: { locale: string; actor: SessionActor; post: Post; area: 'studio' | 'portal' }) {
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const checks = await evaluate(post);
  const media = post.media as unknown as PostMedia[];
  const events = allowedEvents(postMachine, post.status as PostState).filter((ev) => {
    const edge = postMachine.edges.find((e) => e.event === ev && (e.from === '*' || (Array.isArray(e.from) ? e.from.includes(post.status as PostState) : e.from === post.status)));
    return EVENT_LABEL[ev] && (!edge?.roles || actor.roles.some((r) => edge.roles!.includes(r)));
  });
  const slot = area === 'studio' && events.includes('schedule') ? await suggestSlot(actor.orgId, post.clientId) : null;
  const totals = area === 'studio'
    ? await prisma.metricSnapshot.findMany({ where: { publicationId: { in: post.publications.map((p) => p.id) } }, orderBy: { date: 'desc' } })
    : [];
  const latest = (pubId: string) => totals.find((t) => t.publicationId === pubId);
  const fileUrl = (m: PostMedia) =>
    area === 'portal' ? `/api/v1/media/${signMediaKey(m.key, 3600)}/${encodeURIComponent(m.name)}` : `/api/v1/files/${m.key.split('/').map(encodeURIComponent).join('/')}`;

  return (
    <div className="space-y-3">
      <section className="card space-y-2" aria-labelledby="wf">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="wf" className="font-semibold">{T('Status', 'অবস্থা')}</h2>
          <span className={`badge ${STATUS_COLOR[post.status]}`}>{statusText(post.status, locale)}</span>
          {post.scheduledAt && <span className="text-sm text-slate-600">{dhakaInput(post.scheduledAt).replace('T', ' ')} ({T('Dhaka', 'ঢাকা')})</span>}
          {post.approvedAt && <span className="text-xs text-slate-500">{T('approved', 'অনুমোদিত')} {post.approvedAt.toISOString().slice(0, 16)}</span>}
          {post.clientApprovedAt && <span className="text-xs text-slate-500">· {T('client approved', 'ক্লায়েন্ট অনুমোদিত')} {post.clientApprovedAt.toISOString().slice(0, 16)}</span>}
        </div>
        {post.lastComment && ['changes_requested', 'draft'].includes(post.status) && <p className="rounded bg-orange-50 p-2 text-sm text-orange-800">{T('Requested changes', 'চাওয়া পরিবর্তন')}: {post.lastComment}</p>}
        <div className="flex flex-wrap items-end gap-2">
          {events.map((ev) => {
            const [en, b] = EVENT_LABEL[ev]!;
            const act = postEventAction.bind(null, locale, area, post.id, ev);
            if (ev === 'request_changes')
              return (
                <form key={ev} action={act} className="flex flex-wrap gap-2">
                  <input className="input" name="comment" required placeholder={T('What should change?', 'কী পরিবর্তন করতে হবে?')} aria-label={T('Comment', 'মন্তব্য')} />
                  <button className="btn-ghost">{bn ? b : en}</button>
                </form>
              );
            if (ev === 'schedule')
              return (
                <form key={ev} action={act} className="flex flex-wrap items-end gap-2">
                  <label><span className="label">{T('Publish at (Dhaka)', 'প্রকাশের সময় (ঢাকা)')}</span>
                    <input className="input" type="datetime-local" name="scheduledAt" required defaultValue={dhakaInput(post.scheduledAt && post.scheduledAt > new Date() ? post.scheduledAt : slot?.at)} />
                  </label>
                  <button className="btn">{bn ? b : en}</button>
                  {slot && <span className="text-xs text-teal-700">{T('Best hours for this client', 'এই ক্লায়েন্টের সেরা সময়')}: {slot.hours.map((h) => `${h}:00`).join(', ')}</span>}
                </form>
              );
            return (
              <form key={ev} action={act}><button className={ev === 'approve' || ev === 'client_approve' || ev === 'submit' ? 'btn' : 'btn-ghost'}>{bn ? b : en}</button></form>
            );
          })}
        </div>
      </section>

      <section className="card" aria-labelledby="checks">
        <h2 id="checks" className="mb-2 font-semibold">{T('Per-account preview and platform checks', 'অ্যাকাউন্ট অনুযায়ী প্রিভিউ ও প্ল্যাটফর্ম যাচাই')}</h2>
        {checks.length === 0 && <p className="text-sm text-slate-500">{T('No accounts selected.', 'কোনো অ্যাকাউন্ট বাছাই হয়নি।')}</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {checks.map((c) => {
            const pub = post.publications.find((p) => p.id === c.pubId)!;
            const m = latest(pub.id);
            return (
              <article key={c.pubId} className="rounded-lg border border-slate-200 p-3 text-sm">
                <header className="mb-2 flex flex-wrap items-center gap-2">
                  <span className={`badge ${NET_COLOR[c.network]}`}>{NET_LABEL[c.network]}</span>
                  <b>{c.name}</b>
                  <span className={`badge ml-auto ${STATUS_COLOR[pub.status] ?? ''}`}>{pub.status}</span>
                </header>
                {c.network === 'youtube' && post.ytTitle && <p className="font-semibold">{post.ytTitle}</p>}
                <p className="line-clamp-6 whitespace-pre-wrap">{captionFor(post, pub)}</p>
                {media.length > 0 && (
                  <div className="mt-2 flex gap-1 overflow-x-auto">
                    {media.map((x) => x.mediaType === 'image'
                      ? <img key={x.key} src={fileUrl(x)} alt={x.name} className="h-20 w-20 rounded object-cover" />
                      : area === 'portal'
                        ? <video key={x.key} src={fileUrl(x)} controls preload="metadata" className="h-40 rounded bg-black" />
                        : <span key={x.key} className="flex h-20 w-20 items-center justify-center rounded bg-slate-800 text-xs text-white">▶ {x.durationS ? `${x.durationS}s` : 'video'}</span>)}
                  </div>
                )}
                {post.firstComment && (c.network === 'facebook' || c.network === 'instagram') && <p className="mt-1 text-xs text-slate-500">💬 {post.firstComment}</p>}
                {c.result.errors.map((e) => <p key={e} className="mt-1 text-xs font-semibold text-red-700">✕ {e}</p>)}
                {c.result.warnings.map((w) => <p key={w} className="mt-1 text-xs text-amber-700">! {w}</p>)}
                {pub.lastError && <p className="mt-1 text-xs text-red-700">{pub.status === 'published' ? 'ℹ' : '✕'} {pub.lastError}</p>}
                {pub.url && <a className="mt-1 block text-xs text-teal-700 underline" href={pub.url} target="_blank" rel="noopener noreferrer">{T('View live post', 'লাইভ পোস্ট দেখুন')}</a>}
                {pub.externalPostId && !pub.url && <p className="mt-1 text-xs text-slate-500">ID {pub.externalPostId}</p>}
                {m && <p className="mt-1 text-xs text-slate-600">👁 {m.views || m.reach} · ❤ {m.likes} · 💬 {m.comments} · ↗ {m.shares}</p>}
              </article>
            );
          })}
        </div>
        {post.aiGenerated && <p className="mt-2 text-xs text-slate-500">{T('AI-generated media: the AI label is set on YouTube (containsSyntheticMedia) and TikTok (is_aigc).', 'AI মিডিয়া: ইউটিউব ও টিকটকে AI লেবেল দেওয়া হবে।')}</p>}
      </section>
    </div>
  );
}
