import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@ams/db';
import { canComment, canDecide, roundKindFor, type ReviewKind } from '@ams/domain';
import { signMediaKey } from '@ams/channels';
import type { SessionActor } from '@/lib/session';
import { roundFor, jobState } from '@/lib/review';
import { ReviewPlayer, type PlayerComment } from './ReviewPlayer';
import { addCommentAction, resolveCommentAction, versionMetaAction, decideAction } from '@/app/[locale]/studio/jobs/[id]/review/actions';

const KIND: Record<ReviewKind, [string, string]> = { qa: ['QA review', 'QA রিভিউ'], internal: ['Internal review', 'অভ্যন্তরীণ রিভিউ'], client: ['Client review', 'ক্লায়েন্ট রিভিউ'] };
const mediaUrl = (key: string) => `/api/v1/media/${signMediaKey(key, 6 * 3600)}/${encodeURIComponent(key.split('/').pop() ?? 'file')}`;

/** One version under review: player, comments, decision, compare with an earlier version. */
export async function ReviewRoom({ locale, area, jobId, versionId, actor, sp }: { locale: string; area: 'studio' | 'portal'; jobId: string; versionId: string; actor: SessionActor; sp: Record<string, string | undefined> }) {
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const v = await prisma.assetVersion.findFirst({ where: { id: versionId, orgId: actor.orgId }, include: { asset: { include: { versions: { orderBy: { n: 'desc' } } } } } });
  if (!v || v.asset.jobId !== jobId) notFound();
  const job = await prisma.job.findFirst({ where: { id: jobId, orgId: actor.orgId, ...(actor.clientId ? { clientId: actor.clientId } : {}) } });
  if (!job) notFound();
  const round = await roundFor(actor, v.id);
  if (area === 'portal' && !round) notFound();
  const comments = round ? await prisma.reviewComment.findMany({ where: { roundId: round.id }, orderBy: { createdAt: 'asc' } }) : [];
  const users = await prisma.user.findMany({ where: { orgId: actor.orgId, id: { in: [...new Set(comments.map((c) => c.authorId))] } }, select: { id: true, name: true } });
  const kind = round?.kind as ReviewKind | undefined;
  const open = !!round && round.status === 'open' && roundKindFor(jobState(job)) === kind && v.asset.currentVersionId === v.id;
  const mayComment = open && !!kind && canComment(kind, actor.roles);
  const mayDecide = open && !!kind && canDecide(kind, actor.roles);
  const compareId = sp.compare && v.asset.versions.some((x) => x.id === sp.compare && x.id !== v.id) ? sp.compare : null;
  const cmp = compareId ? v.asset.versions.find((x) => x.id === compareId)! : null;
  const base = `/${locale}/${area}/jobs/${jobId}/review`;
  const pc: PlayerComment[] = comments.map((c) => ({
    id: c.id,
    body: c.body,
    author: users.find((u) => u.id === c.authorId)?.name ?? '?',
    timecodeMs: c.timecodeMs,
    x: c.x == null ? null : Number(c.x),
    y: c.y == null ? null : Number(c.y),
    drawing: (c.drawing as [number, number][][] | null) ?? null,
    resolved: c.resolved,
    parentId: c.parentId,
    createdAt: c.createdAt.toISOString(),
    mine: c.authorId === actor.id,
  }));
  const openCount = pc.filter((c) => !c.parentId && !c.resolved).length;
  const older = area === 'studio' ? v.asset.versions.filter((x) => x.id !== v.id) : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link className="text-sm text-teal-700 underline" href={base}>← {T('All files', 'সব ফাইল')}</Link>
        <h1 className="text-xl font-semibold">{v.asset.title} <span className="text-slate-500">v{v.n}</span></h1>
        {kind && <span className="badge">{bn ? KIND[kind][1] : KIND[kind][0]} #{round!.roundNo}</span>}
        {round?.decision && <span className={`badge ${round.decision === 'approve' ? 'bg-green-100 text-green-800' : 'bg-orange-100 text-orange-800'}`}>{round.decision === 'approve' ? T('approved', 'অনুমোদিত') : T('changes requested', 'পরিবর্তন চাওয়া হয়েছে')}</span>}
        {v.asset.currentVersionId !== v.id && <span className="badge bg-slate-200">{T('older version', 'পুরোনো ভার্সন')}</span>}
        {older.length > 0 && (
          <form className="ml-auto flex items-center gap-1 text-sm">
            <label htmlFor="cmp">{T('Compare with', 'তুলনা')}</label>
            <select id="cmp" className="input" name="compare" defaultValue={compareId ?? ''}>
              <option value="">-</option>
              {older.map((x) => <option key={x.id} value={x.id}>v{x.n}</option>)}
            </select>
            <button className="btn-ghost">OK</button>
          </form>
        )}
      </div>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.advanced && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{T('All files approved. The job moved to the next stage.', 'সব ফাইল অনুমোদিত। জব পরের ধাপে গেছে।')}</p>}
      {sp.decided && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{sp.decided === 'approve' ? T('Approved. Waiting for the other files.', 'অনুমোদিত। বাকি ফাইলের অপেক্ষা।') : T('Changes requested. The team has been notified.', 'পরিবর্তন চাওয়া হয়েছে। টিমকে জানানো হয়েছে।')}</p>}
      {v.note && <p className="text-sm text-slate-600">{T('Version note', 'ভার্সন নোট')}: {v.note}</p>}

      <ReviewPlayer
        locale={locale}
        src={mediaUrl(v.storageKey)}
        mime={v.mime}
        label={`v${v.n}`}
        compare={cmp ? { src: mediaUrl(cmp.storageKey), label: `v${cmp.n}` } : null}
        comments={pc}
        canComment={mayComment}
        canResolveAll={!actor.clientId}
        onAdd={addCommentAction.bind(null, locale, round?.id ?? '')}
        onResolve={resolveCommentAction.bind(null, locale)}
        onMeta={area === 'studio' ? versionMetaAction.bind(null, locale, v.id) : undefined}
      />

      {mayDecide && (
        <section className="card space-y-2" aria-labelledby="decide">
          <h2 id="decide" className="font-semibold">{T('Your decision', 'আপনার সিদ্ধান্ত')}</h2>
          <form action={decideAction.bind(null, locale, area, jobId, v.id, round!.id)} className="space-y-2">
            <textarea className="input w-full" name="note" rows={2} placeholder={T('Overall note (required for changes if there are no open comments)', 'সামগ্রিক নোট (খোলা মন্তব্য না থাকলে পরিবর্তনের জন্য দরকার)')} aria-label={T('Note', 'নোট')} />
            <div className="flex flex-wrap gap-2">
              <button className="btn" name="decision" value="approve">✓ {T('Approve this version', 'এই ভার্সন অনুমোদন')}{openCount ? ` (${openCount} ${T('open comments', 'খোলা মন্তব্য')})` : ''}</button>
              <button className="btn-ghost" name="decision" value="changes">↺ {T('Request changes', 'পরিবর্তন চান')}</button>
            </div>
            {kind === 'client' && <p className="text-xs text-slate-500">{T('Approving locks this exact file (SHA-256 recorded) for publishing.', 'অনুমোদন দিলে এই ফাইলটিই (SHA-256 সহ) প্রকাশের জন্য লক হবে।')}</p>}
          </form>
        </section>
      )}
      {open && !mayDecide && kind && <p className="text-xs text-slate-500">{T(`Only ${kind === 'client' ? 'the client' : kind === 'qa' ? 'a reviewer' : 'an approver'} can approve this round.`, `এই রাউন্ড শুধু ${kind === 'client' ? 'ক্লায়েন্ট' : kind === 'qa' ? 'রিভিউয়ার' : 'অ্যাপ্রুভার'} অনুমোদন করতে পারবেন।`)}</p>}
      {!round && area === 'studio' && <p className="text-xs text-slate-500">{T('Review rounds open when the job reaches a review stage (QA, internal, client).', 'জব রিভিউ ধাপে গেলে রিভিউ রাউন্ড খুলবে।')}</p>}
      {v.sha256 && area === 'studio' && <p className="font-mono text-[11px] text-slate-400">SHA-256 {v.sha256}</p>}
    </div>
  );
}
