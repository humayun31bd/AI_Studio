import { prisma, transitionEntity, writeAudit, enqueueJob } from '@ams/db';
import type { Network } from '@ams/domain';
import { PROVIDERS, PermanentError, decryptJson, encryptJson, signMediaKey, resolveKey, appUrl, applySettings, type Tokens, type PublishMedia } from '@ams/channels';
import { log } from './log';

const SYSTEM = (orgId: string) => ({ id: 'system', orgId, roles: ['system' as const] });
export const MAX_PUBLISH_ATTEMPTS = 5;

interface PostMedia {
  key: string;
  name: string;
  size: number;
  type: string;
  mediaType: 'image' | 'video';
}

async function notifyUsers(orgId: string, userIds: (string | null | undefined)[], kind: string, bn: string, en: string, link: string) {
  for (const userId of new Set(userIds.filter(Boolean) as string[])) {
    await prisma.notification.create({ data: { orgId, userId, kind, titleBn: bn, titleEn: en, link } });
  }
}

/** Cron (every minute): due scheduled posts -> publishing; one publish job per target. */
export async function dispatchDuePosts(now = new Date()) {
  const due = await prisma.socialPost.findMany({ where: { status: 'scheduled', scheduledAt: { lte: now } }, include: { publications: true }, take: 50 });
  let jobs = 0;
  for (const post of due) {
    await transitionEntity(prisma, 'socialPost', post.id, 'start', SYSTEM(post.orgId), {});
    for (const p of post.publications.filter((x) => x.status === 'scheduled')) {
      await transitionEntity(prisma, 'publication', p.id, 'start', SYSTEM(post.orgId), {});
      await enqueueJob(prisma, 'publish', 'publication', { publicationId: p.id }, { dedupeKey: `publish:${p.id}:${p.updatedAt.getTime()}`, maxAttempts: MAX_PUBLISH_ATTEMPTS });
      jobs++;
    }
    await settlePost(post.id); // nothing to publish (all already done) -> settle now
  }
  return { posts: due.length, jobs };
}

export async function loadTokens(acc: { id: string; provider: string; externalId: string; tokensEnc: string }) {
  await applySettings(prisma); // admin-entered app keys (30s cache)
  const provider = PROVIDERS[acc.provider as Network];
  let tokens = decryptJson<Tokens>(acc.tokensEnc);
  if (provider.refresh) {
    const fresh = await provider.refresh({ provider: acc.provider as Network, externalId: acc.externalId, tokens });
    if (fresh) {
      tokens = fresh;
      await prisma.channelAccount.update({ where: { id: acc.id }, data: { tokensEnc: encryptJson(fresh), checkedAt: new Date() } });
    }
  }
  return { provider, tokens };
}

/**
 * Publish one target. Transient errors rethrow so the queue retries with backoff;
 * permanent errors (or the last attempt) mark the target failed.
 */
export async function publishPublication(publicationId: string) {
  const pub = await prisma.publication.findUnique({ where: { id: publicationId }, include: { channelAccount: true, post: true } });
  if (!pub || !pub.post) return { skipped: 'missing' };
  if (pub.status !== 'publishing') return { skipped: pub.status };
  const post = pub.post;
  const attempt = pub.attempts + 1;
  await prisma.publication.update({ where: { id: pub.id }, data: { attempts: attempt } });
  const sys = SYSTEM(pub.orgId);
  try {
    if (pub.channelAccount.status === 'disconnected') throw new PermanentError('account disconnected');
    const { provider, tokens } = await loadTokens(pub.channelAccount);
    const media: PublishMedia[] = (post.media as unknown as PostMedia[]).map((m) => ({
      type: m.mediaType,
      url: `${appUrl()}/api/v1/media/${signMediaKey(m.key)}/${encodeURIComponent(m.name)}`,
      path: resolveKey(m.key),
      mime: m.type,
      size: m.size,
      name: m.name,
    }));
    const caption = (pub.caption ?? {}) as { text?: string | null };
    const res = await provider.publish(
      { provider: pub.channelAccount.provider as Network, externalId: pub.channelAccount.externalId, tokens },
      { text: caption.text?.trim() ? caption.text : post.text, title: post.ytTitle ?? undefined, firstComment: post.firstComment ?? undefined, media, aiGenerated: post.aiGenerated },
    );
    await transitionEntity(prisma, 'publication', pub.id, 'succeed', sys, {}, async () => ({
      externalPostId: res.externalId,
      url: res.url ?? null,
      publishedAt: new Date(),
      lastError: res.notes?.length ? res.notes.join(' | ').slice(0, 2000) : null,
    }));
    await settlePost(post.id);
    return { externalId: res.externalId };
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    const permanent = err instanceof PermanentError || attempt >= MAX_PUBLISH_ATTEMPTS;
    log.warn({ publicationId, attempt, permanent, msg }, 'publish failed');
    if (err instanceof PermanentError && err.code === 'auth') {
      await prisma.channelAccount.update({ where: { id: pub.channelAccountId }, data: { status: 'expired', lastError: msg.slice(0, 1000) } });
    }
    if (!permanent) {
      await prisma.publication.update({ where: { id: pub.id }, data: { lastError: `attempt ${attempt}: ${msg}`.slice(0, 2000) } });
      throw err; // queue retries with exponential backoff
    }
    await transitionEntity(prisma, 'publication', pub.id, 'fail', sys, {}, async () => ({ lastError: msg.slice(0, 2000) }));
    await settlePost(post.id);
    return { failed: msg };
  }
}

/** When no target is still running, move the post to published / partially_published / failed. */
export async function settlePost(postId: string) {
  const post = await prisma.socialPost.findUnique({ where: { id: postId }, include: { publications: { include: { channelAccount: true } } } });
  if (!post || post.status !== 'publishing') return;
  const st = post.publications.map((p) => p.status);
  if (st.some((s) => s === 'publishing' || s === 'scheduled')) return;
  const ok = st.filter((s) => s === 'published').length;
  const event = ok === st.length ? 'complete' : ok > 0 ? 'partial' : 'fail';
  await transitionEntity(prisma, 'socialPost', post.id, event, SYSTEM(post.orgId), {});
  const link = `/studio/social/${post.id}`;
  if (event === 'complete') {
    await notifyUsers(post.orgId, [post.createdBy, post.approvedBy], 'post.published', `প্রকাশিত: ${post.name}`, `Published: ${post.name}`, link);
  } else {
    const failed = post.publications.filter((p) => p.status === 'failed').map((p) => p.channelAccount.name).join(', ');
    const publishers = await prisma.user.findMany({ where: { orgId: post.orgId, deletedAt: null, roles: { some: { role: { rbac: { in: ['publisher', 'admin'] } } } } }, select: { id: true } });
    await notifyUsers(post.orgId, [post.createdBy, ...publishers.map((u) => u.id)], 'post.failed', `প্রকাশ ব্যর্থ (${failed}): ${post.name}`, `Publish failed (${failed}): ${post.name}`, link);
  }
}

/* ---------------------------------------------------------------- METRICS */

/** Cron (every 3h): queue metric pulls for posts published in the last 30 days. */
export async function scheduleMetrics(now = new Date()) {
  const pubs = await prisma.publication.findMany({
    where: {
      status: 'published',
      externalPostId: { not: null },
      publishedAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
      OR: [{ metricsAt: null }, { metricsAt: { lt: new Date(now.getTime() - 6 * 3600_000) } }],
    },
    select: { id: true },
    take: 500,
  });
  const slot = Math.floor(now.getTime() / (6 * 3600_000));
  for (const p of pubs) await enqueueJob(prisma, 'metrics', 'publication', { publicationId: p.id }, { dedupeKey: `metrics:${p.id}:${slot}` });
  return { queued: pubs.length };
}

export async function pullMetrics(publicationId: string) {
  const pub = await prisma.publication.findUnique({ where: { id: publicationId }, include: { channelAccount: true } });
  if (!pub?.externalPostId || pub.channelAccount.status === 'disconnected') return { skipped: true };
  const { provider, tokens } = await loadTokens(pub.channelAccount);
  const m = await provider.metrics({ provider: pub.channelAccount.provider as Network, externalId: pub.channelAccount.externalId, tokens }, pub.externalPostId);
  const date = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const data = {
    views: m.views ?? 0,
    reach: m.reach ?? 0,
    likes: m.likes ?? 0,
    comments: m.comments ?? 0,
    shares: m.shares ?? 0,
    saves: m.saves ?? 0,
    clicks: m.clicks ?? 0,
    watchTimeS: BigInt(Math.round(m.watchTimeS ?? 0)),
  };
  await prisma.metricSnapshot.upsert({
    where: { publicationId_date: { publicationId: pub.id, date } },
    create: { orgId: pub.orgId, publicationId: pub.id, date, ...data },
    update: data,
  });
  await prisma.publication.update({ where: { id: pub.id }, data: { metricsAt: new Date() } });
  return { ok: true };
}

export async function socialAudit(orgId: string, entityId: string, action: string, after: object) {
  await writeAudit(prisma, { orgId, actorId: null, entity: 'socialPost', entityId, action, after });
}
