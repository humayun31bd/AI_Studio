'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { TransitionError, type PostEvent } from '@ams/domain';
import { requireActor } from '@/lib/session';
import * as social from '@/lib/social';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const errText = (e: unknown) => (e instanceof TransitionError ? [e.message, ...e.reasons].join(' | ') : (e as Error).message).slice(0, 400);

/** Datetime-local in Asia/Dhaka (UTC+6, no DST) -> Date. */
function dhaka(v: string): Date | null {
  if (!v) return null;
  const d = new Date(`${v}:00+06:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formToPost(fd: FormData) {
  const accountIds = fd.getAll('accountIds').map(String);
  const overrides: Record<string, { text: string }> = {};
  for (const id of accountIds) {
    const t = s(fd, `override_${id}`);
    if (t) overrides[id] = { text: t };
  }
  const durations: Record<string, number> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith('dur_') && String(v).trim()) durations[k.slice(4)] = Number(v);
  return {
    clientId: s(fd, 'clientId'),
    name: s(fd, 'name'),
    text: String(fd.get('text') ?? ''),
    ytTitle: s(fd, 'ytTitle') || null,
    firstComment: s(fd, 'firstComment') || null,
    campaign: s(fd, 'campaign') || null,
    aiGenerated: fd.get('aiGenerated') === 'on',
    needsClientApproval: fd.get('needsClientApproval') === 'on',
    accountIds,
    overrides,
    removeMedia: fd.getAll('removeMedia').map(String),
    durations,
    scheduledAt: dhaka(s(fd, 'scheduledAt')),
  };
}

export async function savePostAction(locale: string, id: string | null, fd: FormData) {
  const actor = await requireActor(locale);
  let postId = id;
  let err = '';
  try {
    const files = fd.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
    const post = await social.savePost(actor, id, formToPost(fd), files);
    postId = post.id;
    if (fd.get('then') === 'submit') await social.postEvent(actor, post.id, 'submit');
  } catch (e) {
    err = errText(e);
  }
  revalidatePath(`/${locale}/studio/social`, 'layout');
  if (!postId) redirect(`/${locale}/studio/social/new?error=${encodeURIComponent(err)}`);
  redirect(`/${locale}/studio/social/${postId}${err ? `?error=${encodeURIComponent(err)}` : '?saved=1'}`);
}

export async function postEventAction(locale: string, area: 'studio' | 'portal', postId: string, event: PostEvent, fd: FormData) {
  const actor = await requireActor(locale);
  let err = '';
  try {
    await social.postEvent(actor, postId, event, { comment: s(fd, 'comment') || undefined, scheduledAt: dhaka(s(fd, 'scheduledAt')) });
  } catch (e) {
    err = errText(e);
  }
  revalidatePath(`/${locale}/${area}/social`, 'layout');
  redirect(`/${locale}/${area}/social/${postId}${err ? `?error=${encodeURIComponent(err)}` : ''}`);
}

/** Calendar drag-and-drop: keep the time of day, change the date. */
export async function moveAction(locale: string, postId: string, isoDate: string): Promise<{ ok: boolean; error?: string }> {
  const actor = await requireActor(locale);
  try {
    const post = await import('@ams/db').then(({ prisma }) => prisma.socialPost.findFirstOrThrow({ where: { id: postId, orgId: actor.orgId } }));
    const prev = post.scheduledAt ?? new Date(`${isoDate}T21:00:00+06:00`);
    const hhmm = new Date(prev.getTime() + 6 * 3600_000).toISOString().slice(11, 16);
    await social.reschedule(actor, postId, new Date(`${isoDate}T${hhmm}:00+06:00`));
    revalidatePath(`/${locale}/studio/social`, 'layout');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: errText(e) };
  }
}

export async function addAccountAction(locale: string, fd: FormData) {
  const actor = await requireActor(locale);
  let q = 'connected=1';
  try {
    await social.addManualAccount(actor, {
      clientId: s(fd, 'clientId'),
      provider: s(fd, 'provider'),
      externalId: s(fd, 'externalId') || `test-${Date.now()}`,
      name: s(fd, 'name'),
      accessToken: s(fd, 'accessToken') || undefined,
      refreshToken: s(fd, 'refreshToken') || undefined,
    });
  } catch (e) {
    q = `error=${encodeURIComponent(errText(e))}`;
  }
  revalidatePath(`/${locale}/studio/social/accounts`);
  redirect(`/${locale}/studio/social/accounts?${q}`);
}

export async function disconnectAction(locale: string, id: string) {
  const actor = await requireActor(locale);
  let q = '';
  try {
    await social.disconnectAccount(actor, id);
  } catch (e) {
    q = `?error=${encodeURIComponent(errText(e))}`;
  }
  revalidatePath(`/${locale}/studio/social/accounts`);
  redirect(`/${locale}/studio/social/accounts${q}`);
}
