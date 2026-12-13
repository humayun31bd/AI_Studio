import { prisma, writeAudit, type TxActor } from '@ams/db';
import { AGENTS, aiDemoMode, budgetStatus, elevenlabs, fal } from '@ams/ai';
import { applySettings } from '@ams/channels';
import { canUploadVersion, isAspect, scriptWarnings, type Actor, type ScriptBlock } from '@ams/domain';
import { z } from 'zod';
import { enqueue } from './queue';
import { jobState } from './review';

/**
 * AI production (roadmap step 3): scripts with versions, AI drafts, voice-over, captions,
 * format resizes and AI images. Heavy work is queued for the worker (render / ai queues);
 * outputs land as new asset versions and go through normal review. Nothing is auto-approved.
 */
type A = Actor & TxActor;

export const PRODUCERS = ['producer', 'creator', 'account_manager', 'admin'];
const assertProducer = (a: Actor) => {
  if (a.clientId || !a.roles.some((r) => PRODUCERS.includes(r))) throw new Error('not allowed');
};

async function staffJob(actor: A, jobId: string) {
  assertProducer(actor);
  return prisma.job.findFirstOrThrow({ where: { id: jobId, orgId: actor.orgId } });
}

export const Block = z.object({
  scene: z.string().trim().max(500).default(''),
  vo: z.string().trim().max(3000).default(''),
  on_screen: z.string().trim().max(500).default(''),
  broll: z.string().trim().max(500).default(''),
  duration_s: z.coerce.number().min(0).max(3600).default(0),
});
const Blocks = z.array(Block).min(1).max(200);
const Lang = z.enum(['bn', 'en']);

export async function loadProduction(actor: A, jobId: string) {
  const job = await staffJob(actor, jobId);
  await applySettings(prisma).catch(() => null);
  const [scripts, renders, assets, runs, budget] = await Promise.all([
    prisma.script.findMany({ where: { orgId: actor.orgId, jobId }, include: { versions: { orderBy: { n: 'desc' } } }, orderBy: { createdAt: 'asc' } }),
    prisma.renderJob.findMany({ where: { orgId: actor.orgId, jobId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    prisma.asset.findMany({ where: { orgId: actor.orgId, jobId }, include: { versions: { orderBy: { n: 'desc' }, take: 1 } }, orderBy: { createdAt: 'asc' } }),
    prisma.aiRun.findMany({ where: { orgId: actor.orgId, entity: 'script', status: { in: ['queued', 'running', 'failed'] }, createdAt: { gt: new Date(Date.now() - 86_400_000) } }, orderBy: { createdAt: 'desc' }, take: 20 }),
    budgetStatus(prisma, actor.orgId).catch(() => null),
  ]);
  const brand = job.briefId ? await prisma.brief.findFirst({ where: { id: job.briefId }, select: { brandId: true, title: true, objective: true, keyMessage: true, audience: true, channels: true, languages: true } }) : null;
  const kit = brand?.brandId ? await prisma.brandKit.findFirst({ where: { brandId: brand.brandId, orgId: actor.orgId } }) : null;
  const scriptIds = new Set(scripts.map((s) => s.id));
  return {
    job,
    state: jobState(job),
    canRender: canUploadVersion(jobState(job)),
    scripts,
    renders,
    assets,
    runs: runs.filter((r) => r.entityId && scriptIds.has(r.entityId)),
    budget,
    brief: brand,
    forbidden: kit?.forbiddenWords ?? [],
    keys: { llm: !!process.env.OPENROUTER_API_KEY, tts: elevenlabs.elevenlabsConfigured(), images: fal.falConfigured(), demo: aiDemoMode() || process.env.AI_MOCK === '1' },
  };
}

/** ElevenLabs voices for the picker (cached 10 min). */
let voiceCache: { at: number; voices: elevenlabs.Voice[] } | null = null;
export async function voices(): Promise<elevenlabs.Voice[]> {
  if (!elevenlabs.elevenlabsConfigured()) return [];
  if (voiceCache && Date.now() - voiceCache.at < 600_000) return voiceCache.voices;
  try {
    voiceCache = { at: Date.now(), voices: await elevenlabs.listVoices() };
    return voiceCache.voices;
  } catch {
    return [];
  }
}

/* ---------------------------------------------------------------- scripts */

export async function createScript(actor: A, jobId: string, raw: { title: unknown; lang: unknown }) {
  await staffJob(actor, jobId);
  const title = z.string().trim().min(1).max(200).parse(raw.title);
  const lang = Lang.parse(raw.lang);
  return prisma.$transaction(async (tx) => {
    const s = await tx.script.create({ data: { orgId: actor.orgId, jobId, title, createdBy: actor.id } });
    await tx.scriptVersion.create({ data: { orgId: actor.orgId, scriptId: s.id, n: 1, lang, authorId: actor.id, blocks: [{ scene: '', vo: '', on_screen: '', broll: '', duration_s: 5 }] as object } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'script', entityId: s.id, action: 'create', after: { title, lang }, ip: actor.ip });
    return s;
  });
}

async function ownScript(actor: A, scriptId: string) {
  assertProducer(actor);
  return prisma.script.findFirstOrThrow({ where: { id: scriptId, orgId: actor.orgId }, include: { versions: { orderBy: { n: 'desc' }, take: 1 } } });
}

/** Save edits as a new version (versions are immutable). Returns the new version, or the latest if nothing changed. */
export async function saveScriptVersion(actor: A, scriptId: string, raw: { blocks: unknown; lang: unknown; note?: unknown }) {
  const s = await ownScript(actor, scriptId);
  if (s.status === 'approved') throw new Error('script is approved; reopen it to edit');
  const blocks = Blocks.parse(raw.blocks);
  const lang = Lang.parse(raw.lang);
  const note = z.string().trim().max(2000).optional().parse(raw.note || undefined);
  const last = s.versions[0];
  if (last && JSON.stringify(Blocks.safeParse(last.blocks).data ?? null) === JSON.stringify(blocks) && last.lang === lang && !note) return last;
  return prisma.$transaction(async (tx) => {
    const v = await tx.scriptVersion.create({ data: { orgId: actor.orgId, scriptId, n: (last?.n ?? 0) + 1, blocks: blocks as object, lang, authorId: actor.id, note: note ?? null } });
    await tx.script.update({ where: { id: scriptId }, data: { status: 'draft' } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'script', entityId: scriptId, action: 'version', after: { n: v.n }, ip: actor.ip });
    return v;
  });
}

/** Lock a version as the approved script (blocks with warnings need an explicit override note). */
export async function approveScript(actor: A, scriptId: string, versionId: string, override?: string) {
  const s = await ownScript(actor, scriptId);
  const v = await prisma.scriptVersion.findFirstOrThrow({ where: { id: versionId, scriptId, orgId: actor.orgId } });
  const job = await prisma.job.findFirstOrThrow({ where: { id: s.jobId, orgId: actor.orgId } });
  const kit = job.briefId ? await prisma.brief.findFirst({ where: { id: job.briefId }, select: { brandId: true } }) : null;
  const forbidden = kit?.brandId ? ((await prisma.brandKit.findFirst({ where: { brandId: kit.brandId } }))?.forbiddenWords ?? []) : [];
  const warnings = scriptWarnings(v.blocks as unknown as ScriptBlock[], v.lang, { forbidden }).filter((w) => w.startsWith('forbidden'));
  if (warnings.length && !override?.trim()) throw new Error(`${warnings.join('; ')}. Add an override note to approve anyway.`);
  await prisma.$transaction(async (tx) => {
    await tx.script.update({ where: { id: scriptId }, data: { status: 'approved', approvedVersionId: v.id } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'script', entityId: scriptId, action: 'approve', after: { versionId: v.id, n: v.n, override: override || undefined }, ip: actor.ip });
  });
}

export async function reopenScript(actor: A, scriptId: string) {
  await ownScript(actor, scriptId);
  await prisma.$transaction(async (tx) => {
    await tx.script.update({ where: { id: scriptId }, data: { status: 'draft' } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'script', entityId: scriptId, action: 'reopen', ip: actor.ip });
  });
}

async function queueAgent(actor: A, agent: 'script_writer' | 'localiser', scriptId: string, input: Record<string, unknown>) {
  if (!process.env.OPENROUTER_API_KEY && !aiDemoMode()) throw new Error('OPENROUTER_API_KEY is not configured (Admin > Settings)');
  const b = await budgetStatus(prisma, actor.orgId);
  if (b.blocked) throw new Error(`AI budget reached (${b.spent.toFixed(2)}/${b.cap} USD)`);
  const run = await prisma.aiRun.create({ data: { orgId: actor.orgId, agent, promptKey: agent, promptVersion: 0, model: 'pending', entity: 'script', entityId: scriptId, status: 'queued', input: input as object } });
  await enqueue('ai', agent, { runId: run.id, orgId: actor.orgId, agent, input, entity: 'script', entityId: scriptId });
  return run.id;
}

/** AI first draft (or a rewrite) as a new version. Context comes from the job's brief and brand kit. */
export async function requestScriptDraft(actor: A, scriptId: string, raw: { format?: unknown; duration?: unknown; language?: unknown; extra?: unknown }) {
  const s = await ownScript(actor, scriptId);
  const job = await prisma.job.findFirstOrThrow({ where: { id: s.jobId, orgId: actor.orgId } });
  const brief = job.briefId ? await prisma.brief.findFirst({ where: { id: job.briefId }, include: { deliverables: true } }) : null;
  const kit = brief?.brandId ? await prisma.brandKit.findFirst({ where: { brandId: brief.brandId, orgId: actor.orgId } }) : null;
  const language = Lang.parse(raw.language ?? 'bn');
  const input = {
    language,
    format: z.string().trim().max(100).parse(raw.format || 'Reel 9:16'),
    duration: z.coerce.number().min(5).max(3600).parse(raw.duration || 30),
    brief: {
      title: brief?.title ?? job.title,
      objective: brief?.objective,
      audience: brief?.audience,
      keyMessage: brief?.keyMessage,
      channels: brief?.channels,
      deliverables: brief?.deliverables?.map((d) => ({ kind: d.kind, format: d.format, qty: d.qty })),
      notes: z.string().trim().max(3000).optional().parse(raw.extra || undefined),
      current_script: s.versions[0] && (s.versions[0].blocks as unknown as ScriptBlock[]).some((b) => b.vo) ? s.versions[0].blocks : undefined,
    },
    brandKit: kit ? { tone: kit.tone, forbiddenWords: kit.forbiddenWords } : {},
  };
  return queueAgent(actor, 'script_writer', scriptId, input);
}

export async function requestLocalise(actor: A, scriptId: string, versionId: string, target: unknown) {
  await ownScript(actor, scriptId);
  const v = await prisma.scriptVersion.findFirstOrThrow({ where: { id: versionId, scriptId, orgId: actor.orgId } });
  const t = Lang.parse(target);
  if (t === v.lang) throw new Error('already in that language');
  return queueAgent(actor, 'localiser', scriptId, { target: t, blocks: v.blocks });
}

/* ----------------------------------------------------------------- renders */

const RenderInput = z.discriminatedUnion('template', [
  z.object({ template: z.literal('resize'), assetVersionId: z.string().uuid(), aspects: z.array(z.string().refine(isAspect)).min(1).max(4), mode: z.enum(['blur', 'pad', 'crop']).default('blur') }),
  z.object({ template: z.literal('captions'), assetVersionId: z.string().uuid(), scriptVersionId: z.string().uuid().optional(), srt: z.string().max(200_000).optional(), fontSize: z.coerce.number().int().min(12).max(200).optional() }),
  z.object({ template: z.literal('tts'), scriptVersionId: z.string().uuid(), voiceId: z.string().max(100).default(''), modelId: z.enum(elevenlabs.TTS_MODELS).default('eleven_multilingual_v2'), speed: z.coerce.number().min(0.7).max(1.2).default(1) }),
  z.object({ template: z.literal('voiceover'), assetVersionId: z.string().uuid(), audioVersionId: z.string().uuid() }),
  z.object({ template: z.literal('image'), prompt: z.string().trim().min(3).max(2000), aspect: z.string().refine(isAspect).default('1:1'), n: z.coerce.number().int().min(1).max(4).default(1), model: z.enum(fal.IMAGE_MODELS).default('fal-ai/flux/schnell') }),
]);
export type RenderRequest = z.input<typeof RenderInput>;

export async function requestRender(actor: A, jobId: string, raw: RenderRequest) {
  const job = await staffJob(actor, jobId);
  const st = jobState(job);
  if (!canUploadVersion(st)) throw new Error(`files are locked while the job is in ${st}`);
  const i = RenderInput.parse(raw);
  const own = async (id: string, kind?: RegExp) => {
    const v = await prisma.assetVersion.findFirstOrThrow({ where: { id, orgId: actor.orgId }, include: { asset: true } });
    if (v.asset.jobId !== jobId) throw new Error('file is from another job');
    if (kind && !kind.test(v.mime)) throw new Error(`${v.asset.title}: wrong file type (${v.mime})`);
    return v;
  };
  if (i.template === 'resize') await own(i.assetVersionId, /^(video|image)\//);
  if (i.template === 'captions' || i.template === 'voiceover') await own(i.assetVersionId, /^video\//);
  if (i.template === 'voiceover') await own(i.audioVersionId, /^audio\//);
  if (i.template === 'captions' && !i.srt && !i.scriptVersionId) throw new Error('pick a script version or paste SRT');
  if ('scriptVersionId' in i && i.scriptVersionId) {
    const sv = await prisma.scriptVersion.findFirstOrThrow({ where: { id: i.scriptVersionId, orgId: actor.orgId }, include: { script: true } });
    if (sv.script.jobId !== jobId) throw new Error('script is from another job');
  }
  if (i.template === 'tts' && !elevenlabs.elevenlabsConfigured() && !aiDemoMode()) throw new Error('ELEVENLABS_API_KEY is not configured (Admin > Settings)');
  if (i.template === 'tts' && elevenlabs.elevenlabsConfigured() && !i.voiceId) throw new Error('pick a voice');
  if (i.template === 'image' && !fal.falConfigured() && !aiDemoMode()) throw new Error('FAL_KEY is not configured (Admin > Settings)');
  const { template, ...params } = i;
  const assetVersionId = 'assetVersionId' in i ? i.assetVersionId : null;
  const rj = await prisma.$transaction(async (tx) => {
    const r = await tx.renderJob.create({ data: { orgId: actor.orgId, jobId, assetVersionId, template, params: params as object, createdBy: actor.id } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'render_job', entityId: r.id, action: 'queue', after: { template }, ip: actor.ip });
    return r;
  });
  await enqueue('render', template, { renderJobId: rj.id });
  return rj;
}

export async function retryRender(actor: A, renderJobId: string) {
  const rj = await prisma.renderJob.findFirstOrThrow({ where: { id: renderJobId, orgId: actor.orgId } });
  await staffJob(actor, rj.jobId!);
  if (rj.status !== 'failed') throw new Error('only failed renders can be retried');
  await prisma.renderJob.update({ where: { id: rj.id }, data: { status: 'queued', log: null } });
  await enqueue('render', rj.template, { renderJobId: rj.id });
}

/* ------------------------------------------------------------ prompt library */

export const AGENT_KEYS = Object.keys(AGENTS) as (keyof typeof AGENTS)[];
const vars = (t: string) => [...new Set([...t.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!))].sort();

export async function promptLibrary(orgId: string) {
  const rows = await prisma.promptTemplate.findMany({ where: { orgId }, orderBy: [{ key: 'asc' }, { version: 'desc' }] });
  return AGENT_KEYS.map((key) => {
    const def = AGENTS[key];
    const versions = rows.filter((r) => r.key === key);
    const active = versions.find((r) => r.active) ?? null;
    return { key, stage: def.stage, tier: def.tier, def: { system: def.system, userTemplate: def.userTemplate }, vars: vars(def.userTemplate), versions, active };
  });
}

/** Save a new prompt version and make it active. Placeholders must match the code default (inputs are fixed). */
export async function savePrompt(actor: A, raw: { key: unknown; system: unknown; userTemplate: unknown; model: unknown }) {
  if (!actor.roles.includes('admin')) throw new Error('admins only');
  const key = z.enum(AGENT_KEYS as [string, ...string[]]).parse(raw.key) as keyof typeof AGENTS;
  const system = z.string().trim().min(20).max(20_000).parse(raw.system);
  const userTemplate = z.string().trim().min(5).max(20_000).parse(raw.userTemplate);
  const model = z.string().trim().min(2).max(100).regex(/^[\w./:-]+$/).parse(raw.model);
  const need = vars(AGENTS[key].userTemplate), have = vars(userTemplate);
  const missing = need.filter((v) => !have.includes(v)), unknown = have.filter((v) => !need.includes(v));
  if (missing.length || unknown.length) throw new Error(`placeholders must be exactly {{${need.join('}}, {{')}}}${missing.length ? `; missing ${missing.join(', ')}` : ''}${unknown.length ? `; unknown ${unknown.join(', ')}` : ''}`);
  return prisma.$transaction(async (tx) => {
    const last = await tx.promptTemplate.findFirst({ where: { orgId: actor.orgId, key }, orderBy: { version: 'desc' } });
    await tx.promptTemplate.updateMany({ where: { orgId: actor.orgId, key }, data: { active: false } });
    const p = await tx.promptTemplate.create({ data: { orgId: actor.orgId, key, version: (last?.version ?? 0) + 1, system, userTemplate, model, outputSchema: {}, active: true } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'prompt_template', entityId: p.id, action: 'save', after: { key, version: p.version, model }, ip: actor.ip });
    return p;
  });
}

/** Activate an older version, or version 0 = the built-in default. */
export async function activatePrompt(actor: A, key: string, version: number) {
  if (!actor.roles.includes('admin')) throw new Error('admins only');
  await prisma.$transaction(async (tx) => {
    await tx.promptTemplate.updateMany({ where: { orgId: actor.orgId, key }, data: { active: false } });
    if (version > 0) await tx.promptTemplate.update({ where: { orgId_key_version: { orgId: actor.orgId, key, version } }, data: { active: true } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'prompt_template', entityId: key, action: 'activate', after: { version }, ip: actor.ip });
  });
}
