'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '@/lib/session';
import { createShortLink, deleteShortLink } from '@/lib/links';

const s = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? '').trim();
  return v === '' ? undefined : v;
};

export async function createLinkAction(locale: string, fd: FormData) {
  const actor = await requireActor(locale);
  let err = '';
  try {
    await createShortLink(actor, {
      targetUrl: s(fd, 'targetUrl'),
      code: s(fd, 'code'),
      campaign: s(fd, 'campaign'),
      label: s(fd, 'label'),
      utmSource: s(fd, 'utmSource'),
      utmMedium: s(fd, 'utmMedium'),
      utmCampaign: s(fd, 'utmCampaign'),
    });
  } catch (e) {
    const z = e as { issues?: { path: string[]; message: string }[] };
    err = z.issues ? z.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ') : (e as Error).message;
  }
  revalidatePath(`/${locale}/studio/links`);
  redirect(`/${locale}/studio/links${err ? `?error=${encodeURIComponent(err.slice(0, 300))}` : ''}`);
}

export async function deleteLinkAction(locale: string, id: string) {
  const actor = await requireActor(locale);
  await deleteShortLink(actor, id);
  revalidatePath(`/${locale}/studio/links`);
}
