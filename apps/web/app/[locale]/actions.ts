'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { TransitionError, type JobEvent } from '@ams/domain';
import { requireActor } from '@/lib/session';
import * as svc from '@/lib/services';
import * as tasks from '@/lib/tasks';

function formToBrief(fd: FormData, clientId?: string) {
  const kinds = fd.getAll('d_kind').map(String);
  const formats = fd.getAll('d_format').map(String);
  const qtys = fd.getAll('d_qty').map(String);
  const durs = fd.getAll('d_duration').map(String);
  const s = (k: string) => {
    const v = String(fd.get(k) ?? '').trim();
    return v === '' ? undefined : v;
  };
  return {
    clientId: clientId ?? s('clientId'),
    brandId: s('brandId') ?? null,
    title: s('title'),
    jobType: s('jobType'),
    objective: s('objective'),
    audience: s('audience'),
    languages: fd.getAll('languages').map(String),
    channels: (s('channels') ?? '').split(',').map((x) => x.trim()).filter(Boolean),
    keyMessage: s('keyMessage'),
    tone: s('tone'),
    budget: s('budget'),
    deadline: s('deadline'),
    deliverables: kinds
      .map((kind, i) => ({ kind, format: formats[i] || undefined, qty: qtys[i] || '1', durationS: durs[i] || undefined }))
      .filter((d) => d.kind),
  };
}

export async function createBriefAction(locale: string, area: 'studio' | 'portal', fd: FormData) {
  const actor = await requireActor(locale);
  const { job } = await svc.createBrief(actor, formToBrief(fd, area === 'portal' ? actor.clientId ?? undefined : undefined));
  if (area === 'portal') await svc.jobTransition(actor, job.id, 'submit');
  redirect(`/${locale}/${area}/jobs/${job.id}`);
}

async function guarded(locale: string, jobId: string, area: string, fn: () => Promise<unknown>) {
  let err = '';
  try {
    await fn();
  } catch (e) {
    err = e instanceof TransitionError ? [e.message, ...e.reasons].join(' | ') : (e as Error).message;
  }
  revalidatePath(`/${locale}/${area}/jobs/${jobId}`);
  if (err) redirect(`/${locale}/${area}/jobs/${jobId}?error=${encodeURIComponent(err.slice(0, 400))}`);
}

export async function transitionAction(locale: string, area: string, jobId: string, event: JobEvent) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, area, () => svc.jobTransition(actor, jobId, event));
}

export async function clarifyAction(locale: string, area: string, jobId: string, briefId: string) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, area, () => svc.requestClarify(actor, briefId));
}

export async function questionAction(locale: string, area: string, jobId: string, briefId: string, qid: string, fd: FormData) {
  const actor = await requireActor(locale);
  const action = fd.get('action') === 'waive' ? 'waive' : 'answer';
  await guarded(locale, jobId, area, () => svc.resolveQuestion(actor, briefId, qid, action, String(fd.get('answer') ?? '')));
}

export async function acceptDeliverableAction(locale: string, area: string, jobId: string, briefId: string, d: { kind: string; format?: string; qty: number; duration_s?: number }) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, area, () => svc.acceptSuggestedDeliverable(actor, briefId, d));
}

export async function buildQuoteAction(locale: string, area: string, jobId: string, briefId: string) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, area, () => svc.buildQuote(actor, briefId));
}

export async function acceptQuoteAction(locale: string, area: string, jobId: string, quoteId: string, fd: FormData) {
  const actor = await requireActor(locale);
  const name = String(fd.get('signer') ?? '').trim();
  const agreed = fd.get('agree') === 'on';
  await guarded(locale, jobId, area, async () => {
    if (!name || !agreed) throw new Error('Name and agreement checkbox are required');
    await svc.acceptQuote(actor, quoteId, name);
  });
}

export async function assignAction(locale: string, jobId: string, assignmentId: string, fd: FormData) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, 'studio', () => svc.assignSlot(actor, assignmentId, String(fd.get('userId'))));
}

export async function respondAction(locale: string, jobId: string, assignmentId: string, accept: boolean) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, 'studio', () => svc.respondAssignment(actor, assignmentId, accept));
}

/* ---------------- brief attachments ---------------- */
export async function attachBriefAction(locale: string, area: string, jobId: string, briefId: string, fd: FormData) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, area, () => svc.addBriefAttachments(actor, briefId, fd.getAll('files').filter((f): f is File => f instanceof File)));
}

export async function detachBriefAction(locale: string, area: string, jobId: string, briefId: string, key: string) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, area, () => svc.removeBriefAttachment(actor, briefId, key));
}

/* ---------------- task loop 2a ---------------- */
export async function startTaskAction(locale: string, jobId: string, taskId: string) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, 'studio', () => tasks.startTask(actor, taskId));
}

export async function submitTaskAction(locale: string, jobId: string, taskId: string, fd: FormData) {
  const actor = await requireActor(locale);
  const hours = String(fd.get('hours') ?? '').trim();
  const links = String(fd.get('links') ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  await guarded(locale, jobId, 'studio', () =>
    tasks.submitTask(actor, taskId, { report: String(fd.get('report') ?? ''), hours: hours || undefined, links }, fd.getAll('files').filter((f): f is File => f instanceof File)),
  );
}

export async function verifyTaskAction(locale: string, jobId: string, taskId: string, fd: FormData) {
  const actor = await requireActor(locale);
  const v = (k: string) => {
    const x = String(fd.get(k) ?? '').trim();
    return x === '' ? undefined : x;
  };
  await guarded(locale, jobId, 'studio', () =>
    tasks.verifyTask(actor, taskId, { decision: v('decision'), comment: v('comment'), quality: v('quality'), timeliness: v('timeliness'), communication: v('communication') }),
  );
}

export async function closeTaskAction(locale: string, jobId: string, taskId: string) {
  const actor = await requireActor(locale);
  await guarded(locale, jobId, 'studio', () => tasks.closeTask(actor, taskId));
}
