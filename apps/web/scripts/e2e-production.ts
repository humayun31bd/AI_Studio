/**
 * AI production acceptance check (demo AI mode, real ffmpeg, real DB and upload disk):
 * script versions + diff -> AI draft and translation via the worker -> approve gate ->
 * upload real video -> resize 9:16/1:1, Bangla caption burn-in, TTS, voice-over mux, AI images ->
 * outputs are new asset versions -> locked during review -> failure path -> prompt library.
 * Run: pnpm --filter @ams/web e2e:production
 */
import { readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prisma } from '@ams/db';
import { diffBlocks, type Role, type ScriptBlock } from '@ams/domain';
import { makeTestVideo, probe } from '@ams/media';
import * as prod from '../lib/production';
import * as review from '../lib/review';
import { resolveKey } from '../lib/storage';
import { runRender } from '../../worker/src/production';
import { aiProcessor } from '../../worker/src/processors';

const ORG = '00000000-0000-4000-8000-000000000001';

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}
async function fails(fn: () => Promise<unknown>, re?: RegExp) {
  try {
    await fn();
    return false;
  } catch (e) {
    return re ? re.test((e as Error).message) : true;
  }
}
async function actorWith(rbac: Role) {
  const u = await prisma.user.findFirstOrThrow({ where: { orgId: ORG, deletedAt: null, ...(rbac === 'client' ? { clientId: { not: null } } : { clientId: null }), roles: { some: { role: { rbac } } } } });
  const roles = await prisma.userRole.findMany({ where: { userId: u.id }, include: { role: true } });
  return { id: u.id, orgId: ORG, roles: roles.map((r) => r.role.rbac as Role), clientId: u.clientId, ip: '10.0.0.7' } as never as Parameters<typeof prod.createScript>[0];
}

/** Run whatever the web layer queued, the way the worker would. */
async function drainAi(runId: string) {
  const q = await prisma.queueJob.findFirstOrThrow({ where: { queue: 'ai', status: 'queued', data: { path: ['runId'], equals: runId } } });
  const res = await aiProcessor({ id: q.id, name: q.name, data: q.data as never });
  await prisma.queueJob.update({ where: { id: q.id }, data: { status: 'done' } });
  return res as { scriptVersionId?: string };
}
async function drainRender(renderJobId: string) {
  const q = await prisma.queueJob.findFirstOrThrow({ where: { queue: 'render', status: 'queued', data: { path: ['renderJobId'], equals: renderJobId } } });
  await prisma.queueJob.update({ where: { id: q.id }, data: { status: 'done' } });
  await runRender(renderJobId);
  return prisma.renderJob.findUniqueOrThrow({ where: { id: renderJobId } });
}
const outputs = (rj: { params: unknown }) => ((rj.params as { outputs?: string[] }).outputs ?? []) as string[];

async function main() {
  process.env.AI_MOCK = '1';
  for (const k of ['OPENROUTER_API_KEY', 'ELEVENLABS_API_KEY', 'FAL_KEY']) delete process.env[k];
  const tag = Date.now().toString(36);
  const PROD = await actorWith('producer');
  const ADMIN = await actorWith('admin');
  const CL = await actorWith('client');
  const job = await prisma.job.create({ data: { orgId: ORG, clientId: (CL as { clientId: string }).clientId, code: `E2E-PR-${tag}`, title: `E2E production ${tag}`, stage: 'production', status: 'producing', createdBy: PROD.id } });

  // ---- scripts
  assert(await fails(() => prod.createScript(CL, job.id, { title: 'x', lang: 'bn' })), 'client cannot create scripts');
  const s = await prod.createScript(PROD, job.id, { title: 'ঈদ রিল ৩০সে', lang: 'bn' });
  const blocks: ScriptBlock[] = [
    { scene: 'দোকানের সামনে', vo: 'ঈদ মোবারক! আমাদের নতুন কালেকশন এসে গেছে।', on_screen: 'ঈদ কালেকশন', broll: 'shop', duration_s: 4 },
    { scene: 'পণ্য', vo: 'সব পণ্যে বিশেষ ছাড়।', on_screen: '২০% ছাড়', broll: 'products', duration_s: 3 },
  ];
  const v2 = await prod.saveScriptVersion(PROD, s.id, { blocks, lang: 'bn', note: 'first pass' });
  assert(v2.n === 2, 'edit saved as v2 (v1 = empty starter)');
  const same = await prod.saveScriptVersion(PROD, s.id, { blocks, lang: 'bn' });
  assert(same.id === v2.id, 'saving unchanged blocks does not create a version');
  assert(await fails(() => prod.saveScriptVersion(PROD, s.id, { blocks: [], lang: 'bn' })), 'empty script rejected');
  const edited = blocks.map((b, i) => (i === 1 ? { ...b, vo: 'সব পণ্যে ২০% ছাড়, শুধু এই সপ্তাহে।' } : b));
  const v3 = await prod.saveScriptVersion(PROD, s.id, { blocks: [...edited, { scene: 'CTA', vo: 'আজই অর্ডার করুন।', on_screen: '', broll: '', duration_s: 3 }], lang: 'bn' });
  const d = diffBlocks(v2.blocks as unknown as ScriptBlock[], v3.blocks as unknown as ScriptBlock[]);
  assert(d[0]!.kind === 'same' && d[1]!.kind === 'changed' && d[1]!.fields.includes('vo') && d[2]!.kind === 'added', 'diff v2→v3: same / vo changed / added');

  // ---- AI draft + translation through the worker (demo provider)
  const runId = await prod.requestScriptDraft(PROD, s.id, { language: 'bn', format: 'Reel 9:16', duration: 10 });
  const r1 = await drainAi(runId);
  const ai = await prisma.scriptVersion.findUniqueOrThrow({ where: { id: r1.scriptVersionId! } });
  assert(ai.aiGenerated && ai.n === 4 && (ai.blocks as unknown as ScriptBlock[]).length === 3 && ai.note?.includes('Hooks'), 'AI draft saved as v4 (aiGenerated, hooks in note)');
  const run = await prisma.aiRun.findUniqueOrThrow({ where: { id: runId } });
  assert(run.status === 'succeeded' && run.model.startsWith('mock:'), 'ai_runs row logged (succeeded, demo model)');
  const loc = await drainAi(await prod.requestLocalise(PROD, s.id, ai.id, 'en'));
  const en = await prisma.scriptVersion.findUniqueOrThrow({ where: { id: loc.scriptVersionId! } });
  assert(en.lang === 'en' && en.n === 5, 'translation saved as v5 in English');
  assert(await fails(() => prod.requestLocalise(PROD, s.id, en.id, 'en'), /already/), 'translate to same language rejected');

  // ---- approve gate
  await prod.approveScript(PROD, s.id, ai.id);
  assert((await prisma.script.findUniqueOrThrow({ where: { id: s.id } })).approvedVersionId === ai.id, 'script approved at v4');
  assert(await fails(() => prod.saveScriptVersion(PROD, s.id, { blocks, lang: 'bn' }), /approved/), 'approved script is locked');
  await prod.reopenScript(PROD, s.id);

  // ---- real video upload + renders
  const dir = mkdtempSync(path.join(tmpdir(), 'ams-e2e-prod-'));
  const src = await makeTestVideo(path.join(dir, 'src.mp4'), { w: 1280, h: 720, seconds: 4, plain: true });
  const up = await review.uploadVersion(PROD as never, job.id, { title: 'ঈদ মাস্টার ১৬:৯' }, new File([readFileSync(src)], 'master.mp4', { type: 'video/mp4' }));

  assert(await fails(() => prod.requestRender(CL, job.id, { template: 'resize', assetVersionId: up.id, aspects: ['9:16'] })), 'client cannot render');
  assert(await fails(() => prod.requestRender(PROD, job.id, { template: 'resize', assetVersionId: up.id, aspects: ['3:2'] })), 'unknown aspect rejected');
  const rz = await drainRender((await prod.requestRender(PROD, job.id, { template: 'resize', assetVersionId: up.id, aspects: ['9:16', '1:1'], mode: 'blur' })).id);
  assert(rz.status === 'done' && outputs(rz).length === 2, `resize done: 2 outputs (${rz.log})`);
  const outs = await prisma.assetVersion.findMany({ where: { id: { in: outputs(rz) } }, include: { asset: true } });
  const dims = outs.map((o) => `${o.width}x${o.height}`).sort();
  assert(JSON.stringify(dims) === JSON.stringify(['1080x1080', '1080x1920']), `outputs are 1080x1920 and 1080x1080 (${dims})`);
  assert(outs.every((o) => o.source === 'render' && o.sha256 && o.asset.jobId === job.id), 'outputs are new assets in the job, source=render, hashed');
  const p916 = await probe(resolveKey(outs.find((o) => o.height === 1920)!.storageKey));
  assert(p916.hasAudio && (p916.durationS ?? 0) > 3.5, 'resized video keeps audio and length');

  const cap = await drainRender((await prod.requestRender(PROD, job.id, { template: 'captions', assetVersionId: up.id, scriptVersionId: v3.id })).id);
  assert(cap.status === 'done' && outputs(cap).length === 1, `Bangla captions burned (${cap.log})`);

  const tts = await drainRender((await prod.requestRender(PROD, job.id, { template: 'tts', scriptVersionId: v3.id })).id);
  const audio = await prisma.assetVersion.findUniqueOrThrow({ where: { id: outputs(tts)[0]! } });
  assert(tts.status === 'done' && audio.mime === 'audio/mpeg' && audio.source === 'ai' && audio.scriptBlockRef === v3.id, 'voice-over generated (demo tone) and linked to the script version');

  const mux = await drainRender((await prod.requestRender(PROD, job.id, { template: 'voiceover', assetVersionId: up.id, audioVersionId: audio.id })).id);
  assert(mux.status === 'done' && (await probe(resolveKey((await prisma.assetVersion.findUniqueOrThrow({ where: { id: outputs(mux)[0]! } })).storageKey))).hasAudio, 'voice-over muxed onto the video');
  assert(await fails(() => prod.requestRender(PROD, job.id, { template: 'voiceover', assetVersionId: audio.id, audioVersionId: audio.id }), /wrong file type/), 'audio as video source rejected');

  const img = await drainRender((await prod.requestRender(PROD, job.id, { template: 'image', prompt: 'Eid gift box on a table, warm light', aspect: '4:5', n: 2 })).id);
  const imgs = await prisma.assetVersion.findMany({ where: { id: { in: outputs(img) } } });
  assert(img.status === 'done' && imgs.length === 2 && imgs.every((i) => i.mime === 'image/png' && i.source === 'ai' && i.width! / i.height! === 0.8), 'two 4:5 AI images (demo) stored');

  // ---- failure path: bad SRT -> failed, notified, retry possible
  const bad = await drainRender((await prod.requestRender(PROD, job.id, { template: 'captions', assetVersionId: up.id, srt: 'not a subtitle' })).id);
  assert(bad.status === 'failed' && bad.log?.includes('no captions'), 'bad captions fail with a clear log');
  assert((await prisma.notification.count({ where: { userId: PROD.id, kind: 'render.failed', link: { contains: job.id } } })) > 0, 'requester notified in-app about the failure');
  await prod.retryRender(PROD, bad.id);
  assert((await prisma.renderJob.findUniqueOrThrow({ where: { id: bad.id } })).status === 'queued', 'failed render can be retried');
  await prisma.queueJob.updateMany({ where: { queue: 'render', status: 'queued', data: { path: ['renderJobId'], equals: bad.id } }, data: { status: 'done' } });

  // ---- locked outside production
  await prisma.job.update({ where: { id: job.id }, data: { stage: 'review', status: 'qa' } });
  assert(await fails(() => prod.requestRender(PROD, job.id, { template: 'image', prompt: 'x y z' }), /locked/), 'renders blocked while the job is in review');

  // ---- prompt library
  assert(await fails(() => prod.savePrompt(PROD, { key: 'script_writer', system: 'x'.repeat(30), userTemplate: '{{language}}', model: 'large' })), 'non-admin cannot edit prompts');
  assert(await fails(() => prod.savePrompt(ADMIN, { key: 'script_writer', system: 'You write scripts. '.repeat(3), userTemplate: 'language: {{language}} {{brief}}', model: 'large' }), /missing/), 'prompt missing placeholders rejected');
  const def = (await import('@ams/ai')).AGENTS.script_writer;
  const p = await prod.savePrompt(ADMIN, { key: 'script_writer', system: `${def.system} Keep sentences short.`, userTemplate: def.userTemplate, model: 'mid' });
  assert(p.active, `prompt saved as active v${p.version}`);
  await prisma.job.update({ where: { id: job.id }, data: { stage: 'production', status: 'producing' } });
  const run2 = await prod.requestScriptDraft(PROD, s.id, { language: 'en' });
  await drainAi(run2);
  assert((await prisma.aiRun.findUniqueOrThrow({ where: { id: run2 } })).promptVersion === p.version, 'next AI run used the edited prompt version');
  await prod.activatePrompt(ADMIN, 'script_writer', 0);
  assert((await prisma.promptTemplate.count({ where: { orgId: ORG, key: 'script_writer', active: true } })) === 0, 'switched back to the built-in default');

  console.log(`\nE2E production OK (job ${job.code})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
