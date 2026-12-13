'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '@/lib/session';
import { telegramCode, telegramSetNotify, telegramUnlink } from '@/lib/inbox';

const go = (locale: string, q: string) => {
  revalidatePath(`/${locale}/studio/telegram`);
  redirect(`/${locale}/studio/telegram${q ? `?${q}` : ''}`);
};

export async function codeAction(locale: string) {
  const a = await requireActor(locale);
  let q = '';
  try {
    q = `code=${await telegramCode(a)}`;
  } catch (e) {
    q = `error=${encodeURIComponent((e as Error).message)}`;
  }
  go(locale, q);
}
export async function notifyAction(locale: string, on: boolean) {
  const a = await requireActor(locale);
  await telegramSetNotify(a, on).catch(() => null);
  go(locale, '');
}
export async function unlinkAction(locale: string) {
  const a = await requireActor(locale);
  await telegramUnlink(a);
  go(locale, '');
}
