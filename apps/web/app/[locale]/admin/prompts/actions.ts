'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '@/lib/session';
import { activatePrompt, savePrompt } from '@/lib/production';
import { requireAdmin } from '../guard';

const msg = (e: unknown) => ((e as Error).message ?? String(e)).slice(0, 400);

export async function savePromptAction(locale: string, key: string, fd: FormData) {
  await requireAdmin(locale);
  const actor = await requireActor(locale);
  let q = `saved=${key}`;
  try {
    await savePrompt(actor, { key, system: fd.get('system'), userTemplate: fd.get('userTemplate'), model: fd.get('model') });
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}&open=${key}`;
  }
  revalidatePath(`/${locale}/admin/prompts`);
  redirect(`/${locale}/admin/prompts?${q}#p-${key}`);
}

export async function activatePromptAction(locale: string, key: string, version: number) {
  await requireAdmin(locale);
  const actor = await requireActor(locale);
  await activatePrompt(actor, key, version);
  revalidatePath(`/${locale}/admin/prompts`);
  redirect(`/${locale}/admin/prompts?saved=${key}#p-${key}`);
}
