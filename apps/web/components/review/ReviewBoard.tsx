import Link from 'next/link';
import { prisma } from '@ams/db';
import { canUploadVersion, type ReviewKind } from '@ams/domain';
import { appUrl } from '@ams/channels';
import type { SessionActor } from '@/lib/session';
import { loadReviewJob } from '@/lib/review';
import { uploadVersionAction, createDeliveryAction, revokeDeliveryAction } from '@/app/[locale]/studio/jobs/[id]/review/actions';

const KIND_LABEL: Record<ReviewKind, [string, string]> = { qa: ['QA', 'QA'], internal: ['Internal', 'অভ্যন্তরীণ'], client: ['Client', 'ক্লায়েন্ট'] };
const mb = (n: bigint | number) => `${(Number(n) / 1048576).toFixed(1)} MB`;

/** Assets of a job: versions, review status per stage, upload (studio) and delivery links (studio). */
export async function ReviewBoard({ locale, area, jobId, actor, sp }: { locale: string; area: 'studio' | 'portal'; jobId: string; actor: SessionActor; sp: Record<string, string | undefined> }) {
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const { job, state, kind, assets, rounds, deliverables } = await loadReviewJob(actor, jobId);
  const studio = area === 'studio';
  const canUpload = studio && canUploadVersion(state) && actor.roles.some((r) => ['producer', 'creator', 'account_manager', 'admin'].includes(r));
  const packs = studio ? await prisma.deliveryPack.findMany({ where: { orgId: actor.orgId, jobId }, orderBy: { createdAt: 'desc' } }) : [];
  const roundOf = (vid: string, k: string) => [...rounds].reverse().find((r) => r.assetVersionId === vid && r.kind === k);
  const badge = (vid: string, k: ReviewKind) => {
    const r = roundOf(vid, k);
    if (!r) return null;
    const cls = r.decision === 'approve' ? 'bg-green-100 text-green-800' : r.decision === 'changes' ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800';
    const txt = r.decision === 'approve' ? T('approved', 'অনুমোদিত') : r.decision === 'changes' ? T('changes', 'পরিবর্তন') : T('in review', 'রিভিউ চলছে');
    return <span key={k} className={`badge ${cls}`}>{bn ? KIND_LABEL[k][1] : KIND_LABEL[k][0]}: {txt}</span>;
  };
  const visibleAssets = area === 'portal' ? assets.filter((a) => a.currentVersionId && (kind === 'client' || rounds.some((r) => r.kind === 'client' && a.versions.some((v) => v.id === r.assetVersionId)))) : assets;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link className="text-sm text-teal-700 underline" href={`/${locale}/${area}/jobs/${job.id}`}>← {job.code}</Link>
        <h1 className="text-xl font-semibold">{T('Files and review', 'ফাইল ও রিভিউ')}: {job.title}</h1>
        <span className="badge">{state}</span>
      </div>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.uploaded && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{T('Uploaded.', 'আপলোড হয়েছে।')}</p>}
      {kind && (
        <p className="rounded bg-blue-50 p-2 text-sm text-blue-900">
          {T(`Review stage: ${KIND_LABEL[kind][0]}. Open each file, leave time-stamped comments, then approve or request changes. When every file is approved the job moves on automatically.`, `রিভিউ ধাপ: ${KIND_LABEL[kind][1]}। প্রতিটি ফাইল খুলে সময় ধরে মন্তব্য দিন, তারপর অনুমোদন বা পরিবর্তন চান। সব ফাইল অনুমোদিত হলে জব স্বয়ংক্রিয়ভাবে পরের ধাপে যাবে।`)}
        </p>
      )}
      {studio && !canUploadVersion(state) && <p className="text-xs text-slate-500">{T('Files are locked in this stage (new versions only while producing or after changes are requested).', 'এই ধাপে ফাইল লক (নতুন ভার্সন শুধু প্রোডাকশনে বা পরিবর্তন চাওয়ার পর)।')}</p>}

      <section className="card" aria-labelledby="files">
        <h2 id="files" className="mb-2 font-semibold">{T('Files', 'ফাইল')}</h2>
        {visibleAssets.length === 0 ? <p className="text-sm text-slate-500">{T('No files yet.', 'এখনও কোনো ফাইল নেই।')}</p> : (
          <ul className="divide-y">
            {visibleAssets.map((a) => {
              const cur = a.versions.find((v) => v.id === a.currentVersionId);
              const d = deliverables.find((x) => x.id === a.deliverableId);
              return (
                <li key={a.id} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{a.title}</b>
                    <span className="badge">{a.kind}</span>
                    {d && <span className="text-xs text-slate-500">{d.kind}{d.format ? ` · ${d.format}` : ''}</span>}
                    {cur && (['qa', 'internal', 'client'] as const).filter((k) => studio || k === 'client').map((k) => badge(cur.id, k))}
                    {cur && <Link className="btn ml-auto text-sm" href={`/${locale}/${area}/jobs/${job.id}/review/${cur.id}`}>{T('Open review', 'রিভিউ খুলুন')} v{cur.n}</Link>}
                  </div>
                  {studio && (
                    <p className="flex flex-wrap gap-2 text-xs text-slate-500">
                      {a.versions.map((v) => (
                        <Link key={v.id} className={v.id === a.currentVersionId ? 'font-semibold text-teal-700' : 'underline'} href={`/${locale}/${area}/jobs/${job.id}/review/${v.id}`}>
                          v{v.n} ({mb(v.size)}{v.durationS ? `, ${Number(v.durationS).toFixed(0)}s` : ''})
                        </Link>
                      ))}
                      {cur?.sha256 && <span title="SHA-256">#{cur.sha256.slice(0, 10)}</span>}
                    </p>
                  )}
                  {canUpload && (
                    <form action={uploadVersionAction.bind(null, locale, job.id)} encType="multipart/form-data" className="flex flex-wrap items-center gap-2 text-sm">
                      <input type="hidden" name="assetId" value={a.id} />
                      <input type="file" name="file" required accept="video/*,image/*,audio/*,application/pdf" aria-label={T('New version file', 'নতুন ভার্সন ফাইল')} />
                      <input className="input" name="note" placeholder={T('What changed?', 'কী বদলেছে?')} maxLength={2000} />
                      <button className="btn-ghost">{T('Upload new version', 'নতুন ভার্সন আপলোড')}</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {canUpload && (
          <form action={uploadVersionAction.bind(null, locale, job.id)} encType="multipart/form-data" className="mt-3 grid gap-2 border-t pt-3 md:grid-cols-4">
            <label><span className="label">{T('New file title', 'নতুন ফাইলের নাম')}</span><input className="input w-full" name="title" required maxLength={200} placeholder={T('e.g. Eid reel 30s', 'যেমন: ঈদ রিল ৩০সে')} /></label>
            <label><span className="label">{T('Deliverable', 'ডেলিভারেবল')}</span>
              <select className="input w-full" name="deliverableId" defaultValue="">
                <option value="">-</option>
                {deliverables.map((d) => <option key={d.id} value={d.id}>{d.kind}{d.format ? ` · ${d.format}` : ''}</option>)}
              </select>
            </label>
            <label><span className="label">{T('File', 'ফাইল')}</span><input className="input w-full" type="file" name="file" required accept="video/*,image/*,audio/*,application/pdf" /></label>
            <div className="flex items-end"><button className="btn">{T('Upload', 'আপলোড')}</button></div>
          </form>
        )}
      </section>

      {studio && (
        <section id="delivery" className="card space-y-3" aria-labelledby="dl">
          <h2 id="dl" className="font-semibold">{T('Client delivery links', 'ক্লায়েন্ট ডেলিভারি লিংক')}</h2>
          {sp.link && (
            <div role="status" className="rounded bg-green-50 p-2 text-sm">
              <p className="font-semibold text-green-800">{T('Link created. Copy it now, it is shown only once:', 'লিংক তৈরি হয়েছে। এখনই কপি করুন, শুধু একবার দেখানো হবে:')}</p>
              <input readOnly className="input mt-1 w-full select-all font-mono text-xs" value={`${appUrl()}/${locale}/d/${sp.link}`} aria-label="Delivery link" />
            </div>
          )}
          {assets.some((a) => a.currentVersionId) ? (
            <form action={createDeliveryAction.bind(null, locale, job.id)} className="space-y-2">
              <div className="grid gap-2 md:grid-cols-3">
                <label><span className="label">{T('Pack name', 'প্যাকের নাম')}</span><input className="input w-full" name="name" required defaultValue={`${job.code} ${T('final files', 'ফাইনাল ফাইল')}`} /></label>
                <label><span className="label">{T('Link valid for (days)', 'লিংকের মেয়াদ (দিন)')}</span><input className="input w-full" name="days" type="number" min={1} max={90} defaultValue={14} /></label>
              </div>
              <fieldset className="flex flex-wrap gap-3 text-sm">
                <legend className="label">{T('Files', 'ফাইল')}</legend>
                {assets.filter((a) => a.currentVersionId).map((a) => {
                  const cur = a.versions.find((v) => v.id === a.currentVersionId)!;
                  const ok = roundOf(cur.id, 'client')?.decision === 'approve' || roundOf(cur.id, 'internal')?.decision === 'approve';
                  return <label key={a.id} className="flex items-center gap-1"><input type="checkbox" name="versionIds" value={cur.id} defaultChecked /> {a.title} v{cur.n} {ok ? '✓' : <span className="text-xs text-amber-700">({T('not approved', 'অনুমোদিত নয়')})</span>}</label>;
                })}
              </fieldset>
              <button className="btn">{T('Create download link', 'ডাউনলোড লিংক তৈরি')}</button>
            </form>
          ) : <p className="text-sm text-slate-500">{T('Upload files first.', 'আগে ফাইল আপলোড করুন।')}</p>}
          {packs.length > 0 && (
            <table className="w-full text-sm">
              <thead><tr className="text-left"><th>{T('Pack', 'প্যাক')}</th><th>{T('Files', 'ফাইল')}</th><th>{T('Expires', 'মেয়াদ')}</th><th>{T('Downloads', 'ডাউনলোড')}</th><th /></tr></thead>
              <tbody>
                {packs.map((p) => {
                  const live = !p.revokedAt && p.expiresAt > new Date();
                  return (
                    <tr key={p.id} className="border-t">
                      <td>{p.name}</td>
                      <td>{p.versionIds.length}</td>
                      <td className={live ? '' : 'text-slate-400'}>{p.revokedAt ? T('revoked', 'বাতিল') : p.expiresAt.toISOString().slice(0, 10)}</td>
                      <td>{p.downloadCount}{p.lastDownloadAt ? <span className="text-xs text-slate-500"> ({p.lastDownloadAt.toISOString().slice(0, 16).replace('T', ' ')})</span> : null}</td>
                      <td>{live && <form action={revokeDeliveryAction.bind(null, locale, job.id, p.id)}><button className="btn-ghost text-xs">{T('Revoke', 'বাতিল')}</button></form>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
