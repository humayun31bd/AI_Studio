import { createHash } from 'node:crypto';
import { prisma, transitionEntity, writeAudit, type TxActor } from '@ams/db';
import {
  checkPost,
  postContentKey,
  bestHours,
  nextSlot,
  POST_EDITABLE,
  NETWORKS,
  type Actor,
  type Network,
  type PostCtx,
  type PostEvent,
  type PostState,
  type RuleResult,
} from '@ams/domain';
import { encryptJson, tiktokAudited, type DiscoveredAccount } from '@ams/channels';
import { z } from 'zod';
import { saveUpload, type StoredFile } from './storage';
import { notify } from './notify';

type A = Actor & TxActor;

export type PostMedia = StoredFile & { mediaType: 'image' | 'video'; durationS?: number | null };
export interface TargetCaption {
  text?: string | null;
  title?: string | null;
  firstComment?: string | null;
}

const STAFF_WRITE = ['account_manager', 'producer', 'creator', 'publisher', 'admin'];
const canWrite = (a: Actor) => a.roles.some((r) => STAFF_WRITE.includes(r));
function assertStaff(a: Actor) {
  if (a.clientId || !canWrite(a)) throw new Error('not allowed');
}

/* ------------------------------------------------------------- accounts */

export async function listAccounts(orgId: string, clientId?: string | null) {
  return prisma.channelAccount.findMany({
    where: { orgId, status: { not: 'disconnected' }, ...(clientId ? { clientId } : {}) },
    orderBy: [{ clientId: 'asc' }, { provider: 'asc' }, { name: 'asc' }],
  });
}

export async function saveDiscovered(actor: A, clientId: string, found: DiscoveredAccount[]) {
  assertStaff(actor);
  await prisma.client.findFirstOrThrow({ where: { id: clientId, orgId: actor.orgId } });
  for (const d of found) {
    const data = { clientId, name: d.name, handle: d.handle ?? null, tokensEnc: encryptJson(d.tokens), expiresAt: d.expiresAt ?? null, status: 'active', lastError: null };
    const row = await prisma.channelAccount.upsert({
      where: { orgId_provider_externalId: { orgId: actor.orgId, provider: d.provider, externalId: d.externalId } },
      create: { orgId: actor.orgId, provider: d.provider, externalId: d.externalId, createdBy: actor.id, ...data },
      update: data,
    });
    await writeAudit(prisma, { orgId: actor.orgId, actorId: actor.id, entity: 'channel_account', entityId: row.id, action: 'connect', after: { provider: d.provider, name: d.name, clientId }, ip: actor.ip });
  }
  return found.length;
}

const ManualInput = z.object({
  clientId: z.string().uuid(),
  provider: z.enum(NETWORKS),
  externalId: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(120),
  accessToken: z.string().trim().max(4000).optional(),
  refreshToken: z.string().trim().max(4000).optional(),
});

/** Admin: add an account by pasting a token (before OAuth app review), or a test channel. */
export async function addManualAccount(actor: A, raw: unknown) {
  const i = ManualInput.parse(raw);
  if (i.provider !== 'test' && !actor.roles.includes('admin')) throw new Error('only admin can paste tokens');
  if (i.provider !== 'test' && !i.accessToken) throw new Error('access token required');
  return saveDiscovered(actor, i.clientId, [
    { provider: i.provider as DiscoveredAccount['provider'], externalId: i.externalId, name: i.name, tokens: { accessToken: i.accessToken || 'test', refreshToken: i.refreshToken || undefined } },
  ]);
}

export async function disconnectAccount(actor: A, id: string) {
  assertStaff(actor);
  const acc = await prisma.channelAccount.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  const pending = await prisma.publication.count({ where: { channelAccountId: id, status: { in: ['scheduled', 'publishing'] } } });
  if (pending) throw new Error(`${pending} scheduled post(s) use this account: unschedule them first`);
  await prisma.channelAccount.update({ where: { id }, data: { status: 'disconnected', tokensEnc: encryptJson({ accessToken: '' }) } });
  await writeAudit(prisma, { orgId: actor.orgId, actorId: actor.id, entity: 'channel_account', entityId: id, action: 'disconnect', before: { status: acc.status }, after: { status: 'disconnected' }, ip: actor.ip });
}

/* ---------------------------------------------------------------- posts */

const PostInput = z.object({
  clientId: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  text: z.string().max(70_000).default(''),
  ytTitle: z.string().trim().max(200).optional().nullable(),
  firstComment: z.string().trim().max(2200).optional().nullable(),
  campaign: z.string().trim().max(80).optional().nullable(),
  aiGenerated: z.boolean().default(false),
  needsClientApproval: z.boolean().default(true),
  accountIds: z.array(z.string().uuid()).max(30).default([]),
  overrides: z.record(z.string().uuid(), z.object({ text: z.string().max(70_000).optional().nullable() })).default({}),
  removeMedia: z.array(z.string()).default([]),
  durations: z.record(z.string(), z.coerce.number().int().min(0).max(86_400)).default({}),
  scheduledAt: z.coerce.date().optional().nullable(),
});
export type PostInputT = z.input<typeof PostInput>;

const mediaType = (mime: string): 'image' | 'video' => (mime.startsWith('video/') ? 'video' : 'image');

/** Create or update (only while editable). Files are stored on the host disk. */
export async function savePost(actor: A, id: string | null, raw: PostInputT, files: File[] = []) {
  assertStaff(actor);
  const i = PostInput.parse(raw);
  await prisma.client.findFirstOrThrow({ where: { id: i.clientId, orgId: actor.orgId } });
  const accounts = await prisma.channelAccount.findMany({ where: { id: { in: i.accountIds }, orgId: actor.orgId, clientId: i.clientId, status: { not: 'disconnected' } } });
  if (accounts.length !== i.accountIds.length) throw new Error('an account does not belong to this client');
  const existing = id ? await prisma.socialPost.findFirstOrThrow({ where: { id, orgId: actor.orgId } }) : null;
  if (existing && !POST_EDITABLE.includes(existing.status as PostState)) throw new Error('approved posts are locked: reopen to edit');
  for (const f of files) if (!/^(image|video)\//.test(f.type)) throw new Error(`${f.name}: only images and videos`);

  const stored: PostMedia[] = [];
  for (const f of files.filter((x) => x.size > 0)) stored.push({ ...(await saveUpload(actor.orgId, f)), mediaType: mediaType(f.type) });
  const media = [...((existing?.media ?? []) as unknown as PostMedia[]).filter((m) => !i.removeMedia.includes(m.key)), ...stored].map((m) => ({
    ...m,
    durationS: i.durations[m.key] ?? i.durations[m.name] ?? m.durationS ?? null,
  }));

  const data = {
    clientId: i.clientId,
    name: i.name,
    text: i.text,
    ytTitle: i.ytTitle || null,
    firstComment: i.firstComment || null,
    campaign: i.campaign || null,
    aiGenerated: i.aiGenerated,
    needsClientApproval: i.needsClientApproval,
    media: media as object[],
    scheduledAt: i.scheduledAt ?? existing?.scheduledAt ?? null,
  };
  return prisma.$transaction(async (tx) => {
    const post = existing
      ? await tx.socialPost.update({ where: { id: existing.id }, data })
      : await tx.socialPost.create({ data: { ...data, orgId: actor.orgId, createdBy: actor.id } });
    // Sync one publication per selected account (draft only; caption override per target).
    const pubs = await tx.publication.findMany({ where: { postId: post.id } });
    for (const p of pubs) if (!i.accountIds.includes(p.channelAccountId)) await tx.publication.delete({ where: { id: p.id } });
    for (const accId of i.accountIds) {
      const caption = { text: i.overrides[accId]?.text?.trim() ? i.overrides[accId]!.text : null };
      const p = pubs.find((x) => x.channelAccountId === accId);
      if (p) await tx.publication.update({ where: { id: p.id }, data: { caption, aiDisclosure: i.aiGenerated } });
      else await tx.publication.create({ data: { orgId: actor.orgId, postId: post.id, channelAccountId: accId, caption, aiDisclosure: i.aiGenerated, status: 'draft' } });
    }
    await writeAudit(tx, {
      orgId: actor.orgId,
      actorId: actor.id,
      entity: 'socialPost',
      entityId: post.id,
      action: existing ? 'update' : 'create',
      before: existing ? { text: existing.text, media: (existing.media as unknown as PostMedia[]).length } : undefined,
      after: { name: i.name, text: i.text, accounts: i.accountIds, media: media.map((m) => ({ name: m.name, sha256: m.sha256 })) },
      ip: actor.ip,
    });
    return post;
  });
}

export async function loadPost(orgId: string, id: string, clientId?: string | null) {
  return prisma.socialPost.findFirst({
    where: { id, orgId, ...(clientId ? { clientId } : {}) },
    include: { publications: { include: { channelAccount: true }, orderBy: { createdAt: 'asc' } } },
  });
}
type LoadedPost = NonNullable<Awaited<ReturnType<typeof loadPost>>>;

export function captionFor(post: Pick<LoadedPost, 'text'>, pub: { caption: unknown }) {
  const c = (pub.caption ?? {}) as TargetCaption;
  return c.text?.trim() ? c.text : post.text;
}

export function contentHash(post: LoadedPost) {
  const key = postContentKey({
    text: post.text,
    title: post.ytTitle,
    firstComment: post.firstComment,
    media: (post.media as unknown as PostMedia[]).map((m) => ({ key: `${m.key}:${m.durationS ?? ''}` })),
    targets: post.publications.map((p) => ({ accountId: p.channelAccountId, text: (p.caption as TargetCaption).text ?? null })),
  });
  return createHash('sha256').update(key).digest('hex');
}

/** Platform rule check per target account. */
export async function evaluate(post: LoadedPost): Promise<{ pubId: string; accountId: string; network: Network; name: string; result: RuleResult }[]> {
  const since = new Date(Date.now() - 86_400_000);
  const media = (post.media as unknown as PostMedia[]).map((m) => ({ type: m.mediaType, mime: m.type, durationS: m.durationS ?? null, sizeBytes: m.size }));
  return Promise.all(
    post.publications.map(async (p) => {
      const network = p.channelAccount.provider as Network;
      const postsLast24h = network === 'instagram' ? await prisma.publication.count({ where: { channelAccountId: p.channelAccountId, status: 'published', publishedAt: { gte: since } } }) : 0;
      const result = checkPost(
        network,
        { text: captionFor(post, p), title: post.ytTitle ?? undefined, firstComment: post.firstComment ?? undefined, media, aiGenerated: post.aiGenerated },
        { postsLast24h, tiktokAudited: tiktokAudited() },
      );
      if (p.channelAccount.status !== 'active') result.errors.push(`account ${p.channelAccount.name} is ${p.channelAccount.status}: reconnect it`);
      return { pubId: p.id, accountId: p.channelAccountId, network, name: p.channelAccount.name, result };
    }),
  );
}

/** Suggested next slot from this client's own engagement history. */
export async function suggestSlot(orgId: string, clientId: string, now = new Date()) {
  const rows = await prisma.metricSnapshot.findMany({
    where: { orgId, publication: { post: { clientId }, publishedAt: { not: null } } },
    include: { publication: { select: { publishedAt: true } } },
    orderBy: { date: 'desc' },
    take: 500,
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.publicationId)) latest.set(r.publicationId, r);
  const hours = bestHours([...latest.values()].map((r) => ({ publishedAt: r.publication.publishedAt!, engagement: r.likes + r.comments + r.shares + r.saves, reach: r.reach || r.views })));
  return { hours, at: nextSlot(now, hours) };
}

/* ------------------------------------------------------------ workflow */

const APPROVER_ROLES = ['approver', 'account_manager', 'admin'];

async function usersWithRoles(orgId: string, rbac: string[]) {
  return prisma.user.findMany({ where: { orgId, deletedAt: null, roles: { some: { role: { rbac: { in: rbac } } } } }, select: { id: true } });
}

/** Fire a post workflow event through the domain machine (rule 1), then side effects. */
export async function postEvent(actor: A, postId: string, event: PostEvent, opts: { comment?: string; scheduledAt?: Date | null } = {}) {
  const post = await loadPost(actor.orgId, postId, actor.clientId ?? undefined);
  if (!post) throw new Error('post not found');
  const checks = await evaluate(post);
  const hash = contentHash(post);
  const scheduledAt = opts.scheduledAt ?? post.scheduledAt;
  if (event === 'schedule' && scheduledAt && scheduledAt.getTime() < Date.now() - 60_000) throw new Error('pick a time in the future');
  const ctx: PostCtx = {
    targets: post.publications.length,
    hasContent: !!post.text.trim() || (post.media as unknown[]).length > 0,
    ruleErrors: checks.reduce((n, c) => n + c.result.errors.length, 0),
    needsClientApproval: post.needsClientApproval,
    actorClientId: actor.clientId ?? null,
    postClientId: post.clientId,
    comment: opts.comment,
    scheduledAt,
    contentHash: hash,
    approvedHash: post.approvedHash,
  };
  const extra: Record<string, unknown> = {};
  if (event === 'approve') Object.assign(extra, { approvedAt: new Date(), approvedBy: actor.id, approvedHash: hash });
  if (event === 'client_approve') Object.assign(extra, { clientApprovedAt: new Date(), clientApprovedBy: actor.id });
  if (event === 'request_changes') Object.assign(extra, { lastComment: opts.comment, approvedHash: null, approvedAt: null, clientApprovedAt: null });
  if (event === 'reopen') Object.assign(extra, { approvedHash: null, approvedAt: null, clientApprovedAt: null });
  if (event === 'schedule') Object.assign(extra, { scheduledAt });
  if (event === 'retry') Object.assign(extra, { scheduledAt: new Date() });

  const after = await transitionEntity(prisma, 'socialPost', post.id, event, actor, ctx, async () => extra);

  // Targets follow the post.
  if (event === 'schedule' || event === 'retry') {
    for (const p of post.publications) {
      const ev = event === 'schedule' && p.status === 'draft' ? 'schedule' : event === 'retry' && p.status === 'failed' ? 'retry' : null;
      if (!ev) continue;
      await transitionEntity(prisma, 'publication', p.id, ev, actor, { assetSha256: hash, approvedSha256: post.approvedHash ?? hash }, async () => ({ scheduledAt, lastError: null, attempts: 0 }));
    }
  }
  if (event === 'unschedule') {
    for (const p of post.publications.filter((x) => x.status === 'scheduled')) await transitionEntity(prisma, 'publication', p.id, 'unschedule', actor, {});
  }

  // In-app notifications (no email).
  const link = `/studio/social/${post.id}`;
  const N = (userId: string | null | undefined, bn: string, en: string, l = link) => notify(prisma, { orgId: actor.orgId, userId, kind: `post.${event}`, bn, en, link: l });
  const to = (after as { status: string }).status;
  if (event === 'submit') for (const u of await usersWithRoles(actor.orgId, APPROVER_ROLES)) if (u.id !== actor.id) await N(u.id, `অনুমোদন দরকার: ${post.name}`, `Needs approval: ${post.name}`);
  if (event === 'approve' && to === 'client_review') {
    const clientUsers = await prisma.user.findMany({ where: { orgId: actor.orgId, clientId: post.clientId, deletedAt: null }, select: { id: true } });
    for (const u of clientUsers) await N(u.id, `আপনার অনুমোদন দরকার: ${post.name}`, `Please approve: ${post.name}`, `/portal/social/${post.id}`);
  }
  if (to === 'approved' || event === 'request_changes') await N(post.createdBy, event === 'request_changes' ? `পরিবর্তন চাওয়া হয়েছে: ${post.name}` : `অনুমোদিত: ${post.name}`, event === 'request_changes' ? `Changes requested: ${post.name}` : `Approved: ${post.name}`);
  return after;
}

/** Calendar drag: move the time of an approved/scheduled post (content stays locked). */
export async function reschedule(actor: A, postId: string, at: Date) {
  assertStaff(actor);
  if (at.getTime() < Date.now()) throw new Error('cannot move a post into the past');
  const post = await prisma.socialPost.findFirstOrThrow({ where: { id: postId, orgId: actor.orgId } });
  if (!['draft', 'in_review', 'client_review', 'changes_requested', 'approved', 'scheduled'].includes(post.status)) throw new Error(`cannot move a ${post.status} post`);
  await prisma.$transaction(async (tx) => {
    await tx.socialPost.update({ where: { id: post.id }, data: { scheduledAt: at } });
    await tx.publication.updateMany({ where: { postId: post.id, status: { in: ['draft', 'scheduled'] } }, data: { scheduledAt: at } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'socialPost', entityId: post.id, action: 'reschedule', before: { scheduledAt: post.scheduledAt }, after: { scheduledAt: at }, ip: actor.ip });
  });
}
