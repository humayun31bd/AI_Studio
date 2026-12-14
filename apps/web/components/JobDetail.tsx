import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { prisma } from '@ams/db';
import { allowedEvents, jobMachine, can, formatBDT, toMinor, type JobState } from '@ams/domain';
import type { SessionActor } from '@/lib/session';
import { recommendFor, briefFiles } from '@/lib/services';
import {
  acceptDeliverableAction,
  acceptQuoteAction,
  assignAction,
  buildQuoteAction,
  clarifyAction,
  attachBriefAction,
  detachBriefAction,
  questionAction,
  respondAction,
  startTaskAction,
  submitTaskAction,
  verifyTaskAction,
  closeTaskAction,
  transitionAction,
} from '@/app/[locale]/actions';

type Bi = { bn?: string; en?: string };
type AiQ = {
  questions?: { id: string; text: Bi; answered?: boolean; waived?: boolean; answer?: string }[];
  conflicts?: { text: Bi; severity: string }[];
  deliverables?: { kind: string; format?: string; qty: number; duration_s?: number; reason?: string }[];
  missing_fields?: { field: string; suggestion?: string }[];
  effort_hours?: number;
};

export async function JobDetail({ locale, area, jobId, actor, error }: { locale: string; area: 'studio' | 'portal'; jobId: string; actor: SessionActor; error?: string }) {
  const t = await getTranslations();
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId: actor.orgId, ...(area === 'portal' ? { clientId: actor.clientId ?? '__none__' } : {}) },
    include: { tasks: { include: { assignments: true, submissions: { orderBy: { n: 'desc' }, include: { verifications: true } }, ratings: true } }, milestones: { orderBy: { dueAt: 'asc' } } },
  });
  if (!job) notFound();
  const brief = job.briefId
    ? await prisma.brief.findFirst({ where: { id: job.briefId, orgId: actor.orgId }, include: { deliverables: true, quotes: { orderBy: { version: 'desc' }, include: { lines: true } } } })
    : null;
  const users = area === 'studio' ? await prisma.user.findMany({ where: { orgId: actor.orgId, clientId: null, authorId: null } }) : [];
  const audit = await prisma.auditLog.findMany({ where: { orgId: actor.orgId, entityId: { in: [job.id, brief?.id ?? ''] } }, orderBy: { createdAt: 'desc' }, take: 20 });
  const lastRun = brief ? await prisma.aiRun.findFirst({ where: { orgId: actor.orgId, entity: 'brief', entityId: brief.id }, orderBy: { createdAt: 'desc' } }) : null;

  const state = (job.stage === 'any' ? job.status : `${job.stage}.${job.status}`) as JobState;
  const events = allowedEvents(jobMachine, state).filter((ev) => {
    const edge = jobMachine.edges.find((e) => e.event === ev);
    return !edge?.roles || actor.roles.some((r) => edge.roles!.includes(r));
  });
  const ai = (brief?.aiQuestions ?? null) as AiQ | null;
  const L = (b?: Bi) => (locale === 'bn' ? b?.bn ?? b?.en : b?.en ?? b?.bn) ?? '';
  const quote = brief?.quotes[0];
  const canEdit = brief ? can(actor, 'brief.edit', { orgId: actor.orgId, clientId: brief.clientId }) : false;
  const bnUi = locale === 'bn';
  const userName = (id?: string | null) => users.find((u) => u.id === id)?.name ?? id?.slice(0, 8) ?? '-';
  const money = (d: { toFixed(n: number): string }) => formatBDT(toMinor(d.toFixed(2)), locale as 'bn' | 'en');

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{job.title}</h1>
        <span className="badge">{job.code}</span>
        <span className="badge bg-teal-50 text-teal-800">{t(`stage.${job.stage}` as 'stage.brief')} · {job.status}</span>
      </header>
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{t('job.gateFailed')}: {error}</p>}

      <section className="card" aria-labelledby="next">
        <h2 id="next" className="mb-2 font-semibold">{t('job.transitions')}</h2>
        <div className="flex flex-wrap gap-2">
          {events.length === 0 && <span className="text-sm text-slate-500">{t('common.empty')}</span>}
          {events.map((ev) => (
            <form key={ev} action={transitionAction.bind(null, locale, area, job.id, ev)}><button className="btn-ghost">{ev}</button></form>
          ))}
          {brief && canEdit && job.stage === 'brief' && (
            <>
              <form action={clarifyAction.bind(null, locale, area, job.id, brief.id)}><button className="btn">{t('brief.clarify')}</button></form>
              {area === 'studio' && job.status === 'submitted' && (
                <form action={buildQuoteAction.bind(null, locale, area, job.id, brief.id)}><button className="btn">{t('brief.buildQuote')}</button></form>
              )}
            </>
          )}
        </div>
        {lastRun && lastRun.status !== 'succeeded' && (
          <p className="mt-2 text-sm text-slate-500" aria-live="polite">{lastRun.status === 'failed' ? `AI: ${lastRun.error}` : t('brief.clarifyQueued')} ({lastRun.status})</p>
        )}
      </section>

      {brief && (
        <section className="card grid gap-2 text-sm md:grid-cols-3">
          <div><b>{t('brief.objective')}:</b> {brief.objective ?? '-'}</div>
          <div><b>{t('brief.languages')}:</b> {brief.languages.join(', ')}</div>
          <div><b>{t('brief.channels')}:</b> {brief.channels.join(', ') || '-'}</div>
          <div><b>{t('brief.deadline')}:</b> {brief.deadline?.toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB') ?? '-'}</div>
          <div><b>{t('brief.budget')}:</b> {brief.budget ? money(brief.budget) : '-'}</div>
          <div className="md:col-span-3"><b>{t('brief.keyMessage')}:</b> {brief.keyMessage ?? '-'}</div>
          <div className="md:col-span-3">
            <b>{t('brief.deliverables')}:</b>{' '}
            {brief.deliverables.map((d) => <span key={d.id} className="badge mr-1">{d.qty} × {d.kind} {d.format ?? ''}</span>)}
          </div>
          <div className="md:col-span-3">
            <b>{bnUi ? 'সংযুক্তি' : 'Attachments'}:</b>{' '}
            {briefFiles(brief.references).length === 0 && <span className="text-slate-500">-</span>}
            <ul className="mt-1 space-y-1">
              {briefFiles(brief.references).map((f) => (
                <li key={f.key} className="flex flex-wrap items-center gap-2">
                  {area === 'studio' ? (
                    <a className="underline" href={`/api/v1/files/${f.key.split('/').map(encodeURIComponent).join('/')}`}>{f.name}</a>
                  ) : (
                    <span>{f.name}</span>
                  )}
                  <span className="text-xs text-slate-500">{(f.size / 1048576).toFixed(1)} MB</span>
                  {canEdit && job.stage === 'brief' && (
                    <form action={detachBriefAction.bind(null, locale, area, job.id, brief.id, f.key)}>
                      <button className="btn-ghost py-0 text-xs">{bnUi ? 'সরান' : 'Remove'}</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
            {canEdit && job.stage === 'brief' && (
              <form action={attachBriefAction.bind(null, locale, area, job.id, brief.id)} className="mt-2 flex flex-wrap items-center gap-2">
                <input aria-label={bnUi ? 'ফাইল' : 'Files'} className="input" type="file" name="files" multiple required />
                <button className="btn-ghost">{bnUi ? 'সংযুক্ত করুন' : 'Attach'}</button>
              </form>
            )}
          </div>
        </section>
      )}

      {ai && brief && (
        <section className="card border-amber-200" aria-labelledby="aiq">
          <h2 id="aiq" className="font-semibold">{t('brief.questions')}</h2>
          <p className="mb-2 text-xs text-amber-700">{t('common.aiDraft')} · {t('brief.effort')}: {ai.effort_hours ?? '-'}</p>
          <ul className="space-y-2">
            {(ai.questions ?? []).map((q) => (
              <li key={q.id} className="rounded border border-slate-200 p-2">
                <p>{L(q.text)}</p>
                {q.answered || q.waived ? (
                  <p className="text-xs text-slate-500">{q.answered ? `${t('brief.answered')}: ${q.answer ?? ''}` : t('brief.waived')}</p>
                ) : canEdit ? (
                  <form action={questionAction.bind(null, locale, area, job.id, brief.id, q.id)} className="mt-1 flex gap-2">
                    <input aria-label={t('brief.answer')} className="input" name="answer" />
                    <button className="btn-ghost" name="action" value="answer">{t('brief.answer')}</button>
                    <button className="btn-ghost" name="action" value="waive">{t('brief.waive')}</button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          {(ai.conflicts ?? []).length > 0 && (
            <>
              <h3 className="mt-3 font-semibold">{t('brief.conflicts')}</h3>
              <ul className="list-disc pl-5 text-sm">{ai.conflicts!.map((c, i) => <li key={i}><span className="badge mr-1">{c.severity}</span>{L(c.text)}</li>)}</ul>
            </>
          )}
          {(ai.deliverables ?? []).length > 0 && canEdit && job.stage === 'brief' && (
            <>
              <h3 className="mt-3 font-semibold">{t('brief.suggested')}</h3>
              <ul className="space-y-1 text-sm">
                {ai.deliverables!.map((d, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span>{d.qty} × {d.kind} {d.format ?? ''} {d.reason ? `(${d.reason})` : ''}</span>
                    <form action={acceptDeliverableAction.bind(null, locale, area, job.id, brief.id, d)}><button className="btn-ghost">{t('brief.accept')}</button></form>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {quote && (
        <section className="card" aria-labelledby="quote">
          <h2 id="quote" className="mb-2 font-semibold">{t('quote.title')} v{quote.version} <a className="btn-ghost ml-2 text-sm font-normal" href={`/${locale}/quotes/${quote.id}/print`} target="_blank" rel="noopener">{t('board.printQuote')}</a></h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th>#</th><th>{t('common.qty')}</th><th>{t('common.unitPrice')}</th><th>{t('common.vat')}</th><th className="text-right">{t('common.total')}</th></tr></thead>
            <tbody>
              {quote.lines.map((l) => (
                <tr key={l.id} className="border-t"><td>{l.description}</td><td>{l.qty.toString()}</td><td>{money(l.unitPrice)}</td><td>{l.vatPct.toString()}%</td><td className="text-right">{money(l.total)}</td></tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t"><td colSpan={4}>{t('common.subtotal')}</td><td className="text-right">{money(quote.subtotal)}</td></tr>
              <tr><td colSpan={4}>{t('common.vat')}</td><td className="text-right">{money(quote.vat)}</td></tr>
              <tr className="font-semibold"><td colSpan={4}>{t('common.total')}</td><td className="text-right">{money(quote.total)}</td></tr>
            </tfoot>
          </table>
          {quote.acceptedAt ? (
            <p className="mt-2 text-sm text-teal-800">{t('quote.accepted')}: {quote.acceptedBy} · {quote.acceptedAt.toISOString()} · IP {quote.acceptedIp}</p>
          ) : can(actor, 'quote.accept', { orgId: actor.orgId, clientId: brief!.clientId }) ? (
            <form action={acceptQuoteAction.bind(null, locale, area, job.id, quote.id)} className="mt-3 flex flex-wrap items-end gap-2">
              <div><label className="label" htmlFor="signer">{t('quote.signer')}</label><input className="input" id="signer" name="signer" required /></div>
              <label className="text-sm"><input type="checkbox" name="agree" required /> {t('quote.agree')}</label>
              <button className="btn">{t('quote.accept')}</button>
            </form>
          ) : null}
        </section>
      )}

      {job.tasks.length > 0 && (
        <section className="card" aria-labelledby="tasks">
          <h2 id="tasks" className="mb-2 font-semibold">{t('job.tasks')}</h2>
          {await Promise.all(
            job.tasks.map(async (task) => (
              <div key={task.id} id={`task-${task.id}`} className="mb-3 scroll-mt-4">
                <h3 className="font-semibold">{task.title} <span className="badge">{task.status}</span></h3>
                <table className="w-full text-sm">
                  <thead><tr className="text-left"><th>{t('job.slot')}</th><th>{t('job.assignee')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead>
                  <tbody>
                    {await Promise.all(
                      task.assignments.map(async (a) => {
                        const recs = area === 'studio' && !a.userId && can(actor, 'team.assign') ? await recommendFor(actor.orgId, a.id) : [];
                        return (
                          <tr key={a.id} className="border-t align-top">
                            <td>{a.slot}</td>
                            <td>{a.userId ? userName(a.userId) : <i>{t('job.open')}</i>}</td>
                            <td>{a.status}</td>
                            <td>
                              {recs.length > 0 && (
                                <form action={assignAction.bind(null, locale, job.id, a.id)} className="flex gap-2">
                                  <select aria-label={t('job.recommend')} className="input" name="userId">
                                    {recs.map((r) => <option key={r.userId} value={r.userId}>{r.name} ({r.score})</option>)}
                                  </select>
                                  <button className="btn-ghost">{t('job.assign')}</button>
                                </form>
                              )}
                              {a.userId === actor.id && a.status === 'assigned' && (
                                <div className="flex gap-2">
                                  <form action={respondAction.bind(null, locale, job.id, a.id, true)}><button className="btn-ghost">{t('job.acceptTask')}</button></form>
                                  <form action={respondAction.bind(null, locale, job.id, a.id, false)}><button className="btn-ghost">{t('job.declineTask')}</button></form>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      }),
                    )}
                  </tbody>
                </table>
                {area === 'studio' && (() => {
                  const accepted = task.assignments.filter((a) => a.userId && a.status === 'accepted');
                  const isAssignee = accepted.some((a) => a.userId === actor.id);
                  const isVerifier = !!task.reportToId && (task.reportToId === actor.id || users.find((u) => u.id === task.reportToId)?.reportToId === actor.id);
                  const last = task.submissions[0];
                  return (
                    <div className="mt-2 space-y-2 rounded border border-slate-200 p-2 text-sm">
                      <p className="text-xs text-slate-500">{t('task.reportTo')}: {userName(task.reportToId)} · rework {task.reworkCount}</p>
                      {isAssignee && ['accepted', 'rework'].includes(task.status) && (
                        <form action={startTaskAction.bind(null, locale, job.id, task.id)}><button className="btn">{t('task.start')}</button></form>
                      )}
                      {isAssignee && task.status === 'in_progress' && (
                        <form action={submitTaskAction.bind(null, locale, job.id, task.id)} className="grid gap-2 md:grid-cols-4" encType="multipart/form-data">
                          <label className="md:col-span-4"><span className="label">{t('task.report')}</span><textarea className="input w-full" name="report" required minLength={3} rows={3} /></label>
                          <label><span className="label">{t('task.hours')}</span><input className="input" name="hours" inputMode="decimal" pattern="\d+(\.\d{1,2})?" /></label>
                          <label className="md:col-span-3"><span className="label">{t('task.links')}</span><textarea className="input w-full" name="links" rows={2} /></label>
                          <label className="md:col-span-4"><span className="label">{t('board.files')}</span><input className="input w-full" type="file" name="files" multiple /></label>
                          <button className="btn md:col-span-4 md:w-fit">{t('task.submit')}</button>
                        </form>
                      )}
                      {isVerifier && task.status === 'submitted' && (
                        <form action={verifyTaskAction.bind(null, locale, job.id, task.id)} className="grid gap-2 md:grid-cols-4">
                          {(['quality', 'timeliness', 'communication'] as const).map((k) => (
                            <label key={k}><span className="label">{t(`task.${k}`)}</span>
                              <select className="input" name={k} defaultValue=""><option value="">-</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select>
                            </label>
                          ))}
                          <label className="md:col-span-4"><span className="label">{t('task.comment')}</span><textarea className="input w-full" name="comment" rows={2} /></label>
                          <div className="flex flex-wrap gap-2 md:col-span-4">
                            <button className="btn" name="decision" value="verify">{t('task.verify')}</button>
                            <button className="btn-ghost" name="decision" value="rework">{t('task.rework')}</button>
                            <button className="btn-ghost" name="decision" value="reject">{t('task.reject')}</button>
                          </div>
                        </form>
                      )}
                      {isVerifier && task.status === 'verified' && (
                        <form action={closeTaskAction.bind(null, locale, job.id, task.id)}><button className="btn-ghost">{t('task.close')}</button></form>
                      )}
                      {last && (
                        <details>
                          <summary className="cursor-pointer">{t('task.submissions')} ({task.submissions.length})</summary>
                          <ul className="mt-1 space-y-1">
                            {task.submissions.map((s) => (
                              <li key={s.id} className="border-t pt-1">
                                <b>#{s.n}</b> {userName(s.submittedBy)} · {s.submittedAt.toISOString().slice(0, 16)} {s.hours ? `· ${s.hours.toString()}h` : ''}
                                <p className="whitespace-pre-wrap">{s.reportText}</p>
                                {(s.outputRefs as (string | { kind: 'file'; key: string; name: string; size: number })[]).map((u) =>
                                  typeof u === 'string' ? (
                                    <a key={u} className="block text-teal-700 underline" href={u} target="_blank" rel="noopener noreferrer">{u}</a>
                                  ) : (
                                    <a key={u.key} className="block text-teal-700 underline" href={`/api/v1/files/${u.key.split('/').map(encodeURIComponent).join('/')}`}>📎 {u.name} ({Math.max(1, Math.round(u.size / 1024))} KB)</a>
                                  ),
                                )}
                                {s.verifications.map((v) => <p key={v.id} className="text-xs text-slate-600">{t('task.decision')}: {v.decision} · {userName(v.verifierId)} {v.comments ? `· ${v.comments}` : ''}</p>)}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  );
                })()}
              </div>
            )),
          )}
        </section>
      )}

      {job.milestones.length > 0 && (
        <section className="card" aria-labelledby="ms">
          <h2 id="ms" className="mb-2 font-semibold">{t('job.milestones')}</h2>
          <ul className="text-sm">{job.milestones.map((m) => <li key={m.id}>{m.kind}: {m.dueAt.toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-GB')}</li>)}</ul>
        </section>
      )}

      {area === 'studio' && (
        <section className="card" aria-labelledby="audit">
          <h2 id="audit" className="mb-2 font-semibold">{t('job.audit')}</h2>
          <ul className="text-xs text-slate-600">{audit.map((a) => <li key={a.id}>{a.createdAt.toISOString()} · {a.entity} · {a.action} · {userName(a.actorId)}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
