'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireActor } from '@/lib/session';
import * as inbox from '@/lib/inbox';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const err = (e: unknown) => `error=${encodeURIComponent(((e as Error).message ?? String(e)).slice(0, 300))}`;

export async function requestReportAction(locale: string, fd: FormData) {
  const a = await requireActor(locale);
  let q = 'ok=queued';
  try {
    await inbox.requestReport(a, s(fd, 'clientId'), s(fd, 'month'));
  } catch (e) {
    q = err(e);
  }
  revalidatePath(`/${locale}/studio/reports`);
  redirect(`/${locale}/studio/reports?${q}`);
}

export async function saveReportAction(locale: string, id: string, fd: FormData) {
  const a = await requireActor(locale);
  let q = 'ok=saved';
  try {
    await inbox.saveReport(a, id, { summaryBn: fd.get('summaryBn'), summaryEn: fd.get('summaryEn') });
    if (s(fd, 'publish') === '1') {
      await inbox.publishReport(a, id, true);
      q = 'ok=published';
    }
  } catch (e) {
    q = err(e);
  }
  revalidatePath(`/${locale}/studio/reports/${id}`);
  redirect(`/${locale}/studio/reports/${id}?${q}`);
}

export async function unpublishReportAction(locale: string, id: string) {
  const a = await requireActor(locale);
  let q = 'ok=unpublished';
  try {
    await inbox.publishReport(a, id, false);
  } catch (e) {
    q = err(e);
  }
  redirect(`/${locale}/studio/reports/${id}?${q}`);
}

export async function rebuildReportAction(locale: string, id: string) {
  const a = await requireActor(locale);
  let q = 'ok=queued';
  try {
    const r = await inbox.loadReport(a, id);
    if (!r) throw new Error('not found');
    await inbox.requestReport(a, r.report.clientId, r.report.month);
  } catch (e) {
    q = err(e);
  }
  redirect(`/${locale}/studio/reports/${id}?${q}`);
}
