'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '@/lib/session';
import * as review from '@/lib/review';

type Area = 'studio' | 'portal';
const msg = (e: unknown) => ((e as Error).message ?? String(e)).slice(0, 300);
const base = (locale: string, area: Area, jobId: string) => `/${locale}/${area}/jobs/${jobId}/review`;

export async function uploadVersionAction(locale: string, jobId: string, fd: FormData) {
  const actor = await requireActor(locale);
  const file = fd.get('file');
  let q = 'uploaded=1';
  try {
    if (!(file instanceof File) || !file.size) throw new Error('choose a file');
    await review.uploadVersion(actor, jobId, { assetId: String(fd.get('assetId') || '') || null, title: String(fd.get('title') || '') || null, deliverableId: String(fd.get('deliverableId') || '') || null, note: String(fd.get('note') || '') || null }, file);
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  revalidatePath(base(locale, 'studio', jobId));
  redirect(`${base(locale, 'studio', jobId)}?${q}`);
}

export async function addCommentAction(locale: string, roundId: string, payload: review.CommentInputT): Promise<{ ok: boolean; error?: string }> {
  const actor = await requireActor(locale);
  try {
    await review.addComment(actor, roundId, payload);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function resolveCommentAction(locale: string, commentId: string, resolved: boolean): Promise<{ ok: boolean; error?: string }> {
  const actor = await requireActor(locale);
  try {
    await review.setResolved(actor, commentId, resolved);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function versionMetaAction(locale: string, versionId: string, meta: { durationS?: number; width?: number; height?: number }) {
  const actor = await requireActor(locale);
  await review.setVersionMeta(actor, versionId, meta).catch(() => undefined);
}

export async function decideAction(locale: string, area: Area, jobId: string, versionId: string, roundId: string, fd: FormData) {
  const actor = await requireActor(locale);
  const decision = fd.get('decision') === 'approve' ? 'approve' : 'changes';
  let q = '';
  try {
    const r = await review.decide(actor, roundId, decision, String(fd.get('note') ?? ''));
    q = r.advanced ? `advanced=${encodeURIComponent(r.event ?? '')}` : `decided=${decision}`;
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  revalidatePath(base(locale, area, jobId), 'layout');
  redirect(`${base(locale, area, jobId)}/${versionId}?${q}`);
}

export async function createDeliveryAction(locale: string, jobId: string, fd: FormData) {
  const actor = await requireActor(locale);
  let q = '';
  try {
    const { token } = await review.createDelivery(actor, jobId, { name: String(fd.get('name') ?? ''), versionIds: fd.getAll('versionIds').map(String), days: fd.get('days') });
    q = `link=${encodeURIComponent(token)}`;
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  revalidatePath(base(locale, 'studio', jobId));
  redirect(`${base(locale, 'studio', jobId)}?${q}#delivery`);
}

export async function revokeDeliveryAction(locale: string, jobId: string, packId: string) {
  const actor = await requireActor(locale);
  await review.revokeDelivery(actor, packId);
  revalidatePath(base(locale, 'studio', jobId));
  redirect(`${base(locale, 'studio', jobId)}#delivery`);
}
