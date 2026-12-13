'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '@/lib/session';
import * as inbox from '@/lib/inbox';

const msg = (e: unknown) => {
  const err = e as Error & { issues?: { path: (string | number)[]; message: string }[] };
  if (err.issues) return err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ').slice(0, 300);
  return (err.message ?? String(e)).slice(0, 300);
};
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const go = (locale: string, path: string, q: string) => {
  revalidatePath(`/${locale}/studio/inbox`, 'layout');
  redirect(`/${locale}/studio/inbox${path}${q ? (path.includes('?') ? '&' : '?') + q : ''}`);
};
async function run(locale: string, path: string, fn: () => Promise<unknown>, ok = '') {
  let q = ok;
  try {
    await fn();
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  go(locale, path, q);
}

const back = (fd: FormData, id: string) => `?${s(fd, 'qs') ? `${s(fd, 'qs')}&` : ''}t=${id}`;

export async function replyAction(locale: string, threadId: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, back(fd, threadId), () => inbox.reply(a, threadId, { text: s(fd, 'text'), aiDrafted: s(fd, 'aiDrafted') }), 'ok=sent');
}
export async function noteAction(locale: string, threadId: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, back(fd, threadId), () => inbox.addNote(a, threadId, s(fd, 'text')));
}
export async function assignAction(locale: string, threadId: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, back(fd, threadId), () => inbox.assign(a, threadId, s(fd, 'userId') || null));
}
export async function statusAction(locale: string, threadId: string, status: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, back(fd, threadId), () => inbox.setStatus(a, threadId, status));
}
export async function aiReplyAction(locale: string, threadId: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, back(fd, threadId), () => inbox.requestAiReply(a, threadId), 'ok=ai');
}
export async function retryAction(locale: string, threadId: string, messageId: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, back(fd, threadId), () => inbox.retryReply(a, messageId));
}

export async function templateAction(locale: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, '/settings', () => inbox.saveTemplate(a, { title: s(fd, 'title'), body: s(fd, 'body'), clientId: s(fd, 'clientId') }), 'ok=1');
}
export async function deleteTemplateAction(locale: string, id: string) {
  const a = await requireActor(locale);
  await run(locale, '/settings', () => inbox.deleteTemplate(a, id), 'ok=1');
}
export async function whatsappAction(locale: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, '/settings', () => inbox.connectWhatsApp(a, { clientId: s(fd, 'clientId'), phoneNumberId: s(fd, 'phoneNumberId'), number: s(fd, 'number'), name: s(fd, 'name'), token: s(fd, 'token') }), 'ok=1');
}
export async function simulateAction(locale: string, fd: FormData) {
  const a = await requireActor(locale);
  await run(locale, '', () => inbox.simulateInbound(a, { accountId: s(fd, 'accountId'), name: s(fd, 'name'), text: s(fd, 'text'), kind: s(fd, 'kind') }), 'ok=sim');
}
