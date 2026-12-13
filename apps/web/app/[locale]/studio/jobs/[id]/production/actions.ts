'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ScriptBlock } from '@ams/domain';
import { requireActor } from '@/lib/session';
import * as prod from '@/lib/production';

const msg = (e: unknown) => {
  const err = e as Error & { issues?: { path: (string | number)[]; message: string }[] };
  if (err.issues) return err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ').slice(0, 300);
  return (err.message ?? String(e)).slice(0, 300);
};
const base = (locale: string, jobId: string) => `/${locale}/studio/jobs/${jobId}/production`;
const back = (locale: string, jobId: string, q: string, hash = '') => {
  revalidatePath(base(locale, jobId));
  redirect(`${base(locale, jobId)}?${q}${hash}`);
};
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();

export async function createScriptAction(locale: string, jobId: string, fd: FormData) {
  const actor = await requireActor(locale);
  let q = 'ok=script';
  let hash = '';
  try {
    const s = await prod.createScript(actor, jobId, { title: str(fd, 'title'), lang: str(fd, 'lang') || 'bn' });
    hash = `#s-${s.id}`;
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  back(locale, jobId, q, hash);
}

export async function saveScriptAction(locale: string, scriptId: string, p: { blocks: ScriptBlock[]; lang: string; note?: string }): Promise<{ ok: boolean; error?: string; n?: number }> {
  const actor = await requireActor(locale);
  try {
    const v = await prod.saveScriptVersion(actor, scriptId, p);
    return { ok: true, n: v.n };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export async function approveScriptAction(locale: string, jobId: string, scriptId: string, versionId: string, fd: FormData) {
  const actor = await requireActor(locale);
  let q = 'ok=approved';
  try {
    await prod.approveScript(actor, scriptId, versionId, str(fd, 'override'));
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  back(locale, jobId, q, `#s-${scriptId}`);
}

export async function reopenScriptAction(locale: string, jobId: string, scriptId: string) {
  const actor = await requireActor(locale);
  await prod.reopenScript(actor, scriptId);
  back(locale, jobId, 'ok=reopened', `#s-${scriptId}`);
}

export async function draftAction(locale: string, jobId: string, scriptId: string, fd: FormData) {
  const actor = await requireActor(locale);
  let q = 'ok=ai';
  try {
    await prod.requestScriptDraft(actor, scriptId, { language: str(fd, 'language'), format: str(fd, 'format'), duration: str(fd, 'duration'), extra: str(fd, 'extra') });
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  back(locale, jobId, q, `#s-${scriptId}`);
}

export async function localiseAction(locale: string, jobId: string, scriptId: string, versionId: string, fd: FormData) {
  const actor = await requireActor(locale);
  let q = 'ok=ai';
  try {
    await prod.requestLocalise(actor, scriptId, versionId, str(fd, 'target'));
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  back(locale, jobId, q, `#s-${scriptId}`);
}

export async function renderAction(locale: string, jobId: string, fd: FormData) {
  const actor = await requireActor(locale);
  let q = 'ok=render';
  try {
    const template = str(fd, 'template');
    const o = (k: string) => str(fd, k) || undefined;
    const req: prod.RenderRequest =
      template === 'resize'
        ? { template, assetVersionId: str(fd, 'assetVersionId'), aspects: fd.getAll('aspects').map(String), mode: (o('mode') ?? 'blur') as 'blur' }
        : template === 'captions'
          ? { template, assetVersionId: str(fd, 'assetVersionId'), scriptVersionId: o('scriptVersionId'), srt: o('srt'), fontSize: o('fontSize') as never }
          : template === 'tts'
            ? { template, scriptVersionId: str(fd, 'scriptVersionId'), voiceId: str(fd, 'voiceId'), modelId: o('modelId') as never, speed: o('speed') as never }
            : template === 'voiceover'
              ? { template, assetVersionId: str(fd, 'assetVersionId'), audioVersionId: str(fd, 'audioVersionId') }
              : { template: 'image', prompt: str(fd, 'prompt'), aspect: o('aspect') ?? '1:1', n: o('n') as never, model: o('model') as never };
    await prod.requestRender(actor, jobId, req);
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  back(locale, jobId, q, '#renders');
}

export async function retryRenderAction(locale: string, jobId: string, renderJobId: string) {
  const actor = await requireActor(locale);
  let q = 'ok=render';
  try {
    await prod.retryRender(actor, renderJobId);
  } catch (e) {
    q = `error=${encodeURIComponent(msg(e))}`;
  }
  back(locale, jobId, q, '#renders');
}
