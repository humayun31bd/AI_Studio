import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prisma, writeAudit } from '@ams/db';
import { aiDemoMode, elevenlabs, fal } from '@ams/ai';
import { resolveKey } from '@ams/channels';
import { ASPECTS, cuesFromScript, isAspect, toSrt, voText, type FitMode, type ScriptBlock } from '@ams/domain';
import { burnCaptions, ffmpeg, muxAudio, probe, resize } from '@ams/media';
import { log } from './log';

/**
 * Render queue (roadmap step 3). Every output becomes a NEW asset version on disk (source "render"
 * or "ai") so it goes through the normal review flow; nothing is sent to the client automatically.
 */
export type RenderTemplate = 'resize' | 'captions' | 'tts' | 'image' | 'voiceover';

interface Out {
  file: string;
  mime: string;
  title: string;
  /** add as a new version of this asset instead of a new asset */
  assetId?: string;
  scriptBlockRef?: string;
}

const safe = (n: string) => n.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '_').slice(-80) || 'file';

/** Copy a rendered temp file into UPLOAD_DIR and create the asset version. */
async function store(orgId: string, jobId: string, out: Out, createdBy: string | null, source: 'render' | 'ai') {
  const ext = path.extname(out.file) || '.bin';
  const key = `${orgId}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}-${safe(out.title)}${ext}`;
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await copyFile(out.file, full);
  const buf = await readFile(full);
  const sha256 = createHash('sha256').update(buf).digest('hex');
  let meta: { w?: number; h?: number; d?: number | null } = {};
  if (/^(video|image)\//.test(out.mime)) {
    const p = await probe(full).catch(() => null);
    if (p) meta = { w: p.w, h: p.h, d: out.mime.startsWith('video') ? p.durationS : null };
  }
  return prisma.$transaction(async (tx) => {
    const asset = out.assetId
      ? await tx.asset.findFirstOrThrow({ where: { id: out.assetId, orgId, jobId } })
      : await tx.asset.create({ data: { orgId, jobId, kind: out.mime.split('/')[0]!, title: out.title.slice(0, 200) } });
    const last = await tx.assetVersion.findFirst({ where: { assetId: asset.id }, orderBy: { n: 'desc' } });
    const v = await tx.assetVersion.create({
      data: {
        orgId,
        assetId: asset.id,
        n: (last?.n ?? 0) + 1,
        storageKey: key,
        mime: out.mime,
        size: BigInt((await stat(full)).size),
        sha256,
        source,
        width: meta.w ?? null,
        height: meta.h ?? null,
        durationS: meta.d ?? null,
        scriptBlockRef: out.scriptBlockRef ?? null,
        createdBy,
      },
    });
    await tx.asset.update({ where: { id: asset.id }, data: { currentVersionId: v.id } });
    await writeAudit(tx, { orgId, actorId: createdBy ?? undefined, entity: 'asset_version', entityId: v.id, action: `render.${source}`, after: { assetId: asset.id, n: v.n, sha256 } });
    return v;
  });
}

async function sourceFile(orgId: string, versionId: string | null) {
  if (!versionId) throw new Error('source file missing');
  const v = await prisma.assetVersion.findFirstOrThrow({ where: { id: versionId, orgId }, include: { asset: true } });
  return { v, file: resolveKey(v.storageKey) };
}

async function scriptVersion(orgId: string, id: unknown) {
  const sv = await prisma.scriptVersion.findFirstOrThrow({ where: { id: String(id), orgId }, include: { script: true } });
  return { sv, blocks: sv.blocks as unknown as ScriptBlock[] };
}

/** Text-to-speech, or a quiet tone in demo mode (AI_MOCK=1 without an ElevenLabs key). */
async function speak(dir: string, text: string, p: Record<string, unknown>, seconds: number) {
  const file = path.join(dir, 'voice.mp3');
  if (elevenlabs.elevenlabsConfigured()) {
    const audio = await elevenlabs.textToSpeech({
      text,
      voiceId: String(p.voiceId || ''),
      modelId: String(p.modelId || 'eleven_multilingual_v2'),
      languageCode: p.lang === 'bn' ? 'bn' : p.lang === 'en' ? 'en' : undefined,
      speed: Number(p.speed) || 1,
    });
    await writeFile(file, Buffer.from(audio));
  } else if (aiDemoMode()) {
    await ffmpeg(['-y', '-f', 'lavfi', '-i', `sine=frequency=330:sample_rate=44100:duration=${Math.max(1, seconds)}`, '-af', 'volume=0.2', '-c:a', 'libmp3lame', '-b:a', '128k', file]);
  } else throw new Error('ELEVENLABS_API_KEY is not configured (Admin > Settings)');
  return file;
}

export async function runRender(renderJobId: string) {
  const rj = await prisma.renderJob.findUniqueOrThrow({ where: { id: renderJobId } });
  if (rj.status === 'done') return { skipped: true };
  if (!rj.jobId) throw new Error('render job has no job');
  await prisma.renderJob.update({ where: { id: rj.id }, data: { status: 'running', log: null } });
  const p = rj.params as Record<string, unknown>;
  const dir = await mkdtemp(path.join(tmpdir(), 'ams-render-'));
  const t0 = Date.now();
  try {
    const outs: (Out & { source: 'render' | 'ai' })[] = [];
    switch (rj.template as RenderTemplate) {
      case 'resize': {
        const { v, file } = await sourceFile(rj.orgId, rj.assetVersionId);
        const aspects = (Array.isArray(p.aspects) ? p.aspects : [p.aspect]).map(String).filter(isAspect);
        if (!aspects.length) throw new Error('no aspect');
        const mode = (['blur', 'pad', 'crop'].includes(String(p.mode)) ? p.mode : 'blur') as FitMode;
        for (const a of aspects) {
          const r = await resize(file, dir, a, mode);
          outs.push({ file: r.path, mime: r.mime, title: `${v.asset.title} ${a}`, source: 'render' });
        }
        break;
      }
      case 'captions': {
        const { v, file } = await sourceFile(rj.orgId, rj.assetVersionId);
        let srt = typeof p.srt === 'string' ? p.srt : '';
        if (!srt && p.scriptVersionId) srt = toSrt(cuesFromScript((await scriptVersion(rj.orgId, p.scriptVersionId)).blocks, Number(p.maxChars) || 42));
        if (!srt.includes('-->')) throw new Error('no captions');
        const out = path.join(dir, 'captioned.mp4');
        await burnCaptions(file, srt, out, { fontSize: Number(p.fontSize) || undefined });
        outs.push({ file: out, mime: 'video/mp4', title: `${v.asset.title} (captions)`, source: 'render' });
        break;
      }
      case 'tts': {
        const { sv, blocks } = await scriptVersion(rj.orgId, p.scriptVersionId);
        const text = voText(blocks);
        if (!text) throw new Error('script has no voice-over text');
        if (text.length > 5000) throw new Error('voice-over text over 5000 characters, split the script');
        const file = await speak(dir, text, { ...p, lang: sv.lang }, blocks.reduce((a, b) => a + (Number(b.duration_s) || 0), 0));
        outs.push({ file, mime: 'audio/mpeg', title: `${sv.script.title} VO v${sv.n}`, source: 'ai', scriptBlockRef: `${sv.id}` });
        break;
      }
      case 'voiceover': {
        // replace a video's audio with an existing voice-over file
        const { v, file } = await sourceFile(rj.orgId, rj.assetVersionId);
        const audio = await sourceFile(rj.orgId, String(p.audioVersionId || ''));
        const out = path.join(dir, 'with-vo.mp4');
        await muxAudio(file, audio.file, out);
        outs.push({ file: out, mime: 'video/mp4', title: `${v.asset.title} (VO)`, source: 'render' });
        break;
      }
      case 'image': {
        const aspect = isAspect(String(p.aspect)) ? (String(p.aspect) as keyof typeof ASPECTS) : '1:1';
        // fal wants sizes divisible by 16 and about 1 MP: keep the exact ratio (e.g. 4:5 -> 768x960)
        const [ap, aq] = aspect.split(':').map(Number) as [number, number];
        const m = Math.max(1, Math.floor(1024 / (16 * Math.max(ap, aq))));
        const W = 16 * ap * m, H = 16 * aq * m;
        const n = Math.min(4, Math.max(1, Number(p.n) || 1));
        const prompt = String(p.prompt || '').slice(0, 2000);
        if (!prompt) throw new Error('prompt required');
        if (fal.falConfigured()) {
          const imgs = await fal.generateImages({ prompt, width: W, height: H, n, model: p.model as fal.ImageModel });
          for (const [i, img] of imgs.entries()) {
            const d = await fal.download(img.url);
            const ext = d.type.includes('png') ? '.png' : d.type.includes('webp') ? '.webp' : '.jpg';
            const f = path.join(dir, `img${i}${ext}`);
            await writeFile(f, d.buf);
            outs.push({ file: f, mime: d.type.split(';')[0]!, title: `AI ${aspect} ${i + 1}: ${prompt.slice(0, 40)}`, source: 'ai' });
          }
        } else if (aiDemoMode()) {
          for (let i = 0; i < n; i++) {
            const f = path.join(dir, `img${i}.png`);
            await ffmpeg(['-y', '-f', 'lavfi', '-i', `color=c=0x${(0x336699 + i * 0x202020).toString(16).slice(-6)}:size=${W}x${H}`, '-frames:v', '1', f]);
            outs.push({ file: f, mime: 'image/png', title: `AI ${aspect} ${i + 1} (demo): ${prompt.slice(0, 40)}`, source: 'ai' });
          }
        } else throw new Error('FAL_KEY is not configured (Admin > Settings)');
        break;
      }
      default:
        throw new Error(`unknown template ${rj.template}`);
    }
    const versions = [];
    for (const o of outs) versions.push(await store(rj.orgId, rj.jobId, o, rj.createdBy, o.source));
    await prisma.renderJob.update({
      where: { id: rj.id },
      data: { status: 'done', outputVersionId: versions[0]?.id ?? null, log: `${versions.length} file(s) in ${((Date.now() - t0) / 1000).toFixed(1)}s`, params: { ...p, outputs: versions.map((v) => v.id) } as object },
    });
    if (rj.createdBy) {
      await prisma.notification
        .create({ data: { orgId: rj.orgId, userId: rj.createdBy, kind: 'render.done', titleBn: `রেন্ডার সম্পন্ন (${rj.template}): ${versions.length}টি ফাইল`, titleEn: `Render done (${rj.template}): ${versions.length} file(s)`, link: `/studio/jobs/${rj.jobId}/production` } })
        .catch(() => null);
    }
    return { outputs: versions.map((v) => v.id) };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 2000);
    log.error({ renderJobId, err: msg }, 'render failed');
    await prisma.renderJob.update({ where: { id: rj.id }, data: { status: 'failed', log: msg } });
    if (rj.createdBy)
      await prisma.notification
        .create({ data: { orgId: rj.orgId, userId: rj.createdBy, kind: 'render.failed', titleBn: `রেন্ডার ব্যর্থ (${rj.template})`, titleEn: `Render failed (${rj.template})`, link: `/studio/jobs/${rj.jobId}/production` } })
        .catch(() => null);
    // permanent: do not retry (the user re-runs after fixing input/keys)
    return { failed: msg };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Save an AI agent result for a script as a new (unapproved) version. */
export async function saveAiScriptVersion(orgId: string, scriptId: string, runId: string, output: { blocks: ScriptBlock[]; hooks?: string[]; cultural_notes?: string[] }, lang: string) {
  return prisma.$transaction(async (tx) => {
    const last = await tx.scriptVersion.findFirst({ where: { scriptId }, orderBy: { n: 'desc' } });
    const note = [output.hooks?.length ? `Hooks: ${output.hooks.join(' | ')}` : '', output.cultural_notes?.length ? `Notes: ${output.cultural_notes.join(' | ')}` : '', `AI run ${runId}`].filter(Boolean).join('\n');
    return tx.scriptVersion.create({ data: { orgId, scriptId, n: (last?.n ?? 0) + 1, blocks: output.blocks as object, lang, aiGenerated: true, note } });
  });
}
