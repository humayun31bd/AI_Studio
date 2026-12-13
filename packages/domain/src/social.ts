import type { ActorRole, MachineDef } from './state/engine';

const gate = (cond: boolean, msg: string) => (cond ? [] : [msg]);

/* ------------------------------------------------------------ SOCIAL POST */

export const POST_STATES = [
  'draft',
  'in_review',
  'client_review',
  'changes_requested',
  'approved',
  'scheduled',
  'publishing',
  'published',
  'partially_published',
  'failed',
] as const;
export type PostState = (typeof POST_STATES)[number];
export const POST_EVENTS = [
  'submit',
  'approve',
  'client_approve',
  'request_changes',
  'reopen',
  'schedule',
  'unschedule',
  'start',
  'complete',
  'partial',
  'fail',
  'retry',
] as const;
export type PostEvent = (typeof POST_EVENTS)[number];

export interface PostCtx {
  targets?: number;
  hasContent?: boolean;
  ruleErrors?: number;
  needsClientApproval?: boolean;
  actorClientId?: string | null;
  postClientId?: string | null;
  comment?: string;
  scheduledAt?: Date | null;
  now?: Date;
  /** Hash of caption + media + targets now vs at approval: approved content is locked. */
  contentHash?: string;
  approvedHash?: string | null;
}

const WRITERS: ActorRole[] = ['account_manager', 'producer', 'creator', 'publisher', 'admin'];
const APPROVERS: ActorRole[] = ['approver', 'account_manager', 'admin'];
const PUBLISHERS: ActorRole[] = ['publisher', 'account_manager', 'admin'];
const SYS: ActorRole[] = ['system'];

export const postMachine: MachineDef<PostState, PostEvent, PostCtx> = {
  entity: 'social_post',
  states: POST_STATES,
  events: POST_EVENTS,
  edges: [
    {
      from: ['draft', 'changes_requested'],
      event: 'submit',
      to: 'in_review',
      roles: WRITERS,
      guard: (c) => [
        ...gate((c.targets ?? 0) > 0, 'pick at least one account'),
        ...gate(!!c.hasContent, 'caption or media required'),
        ...gate((c.ruleErrors ?? 0) === 0, 'fix platform rule errors first'),
      ],
    },
    {
      from: 'in_review',
      event: 'approve',
      to: (_s, c) => (c.needsClientApproval ? 'client_review' : 'approved'),
      roles: APPROVERS,
      guard: (c) => gate((c.ruleErrors ?? 0) === 0, 'fix platform rule errors first'),
    },
    {
      from: 'client_review',
      event: 'client_approve',
      to: 'approved',
      roles: ['client'],
      guard: (c) => gate(!!c.actorClientId && c.actorClientId === c.postClientId, 'only this client can approve'),
    },
    {
      from: ['in_review', 'client_review'],
      event: 'request_changes',
      to: 'changes_requested',
      roles: [...APPROVERS, 'client'],
      guard: (c) => gate(!!c.comment?.trim(), 'comment required'),
    },
    { from: ['approved', 'failed'], event: 'reopen', to: 'draft', roles: WRITERS },
    {
      from: 'approved',
      event: 'schedule',
      to: 'scheduled',
      roles: PUBLISHERS,
      guard: (c) => [
        ...gate(!!c.scheduledAt, 'pick a date and time'),
        ...gate(!!c.approvedHash && c.contentHash === c.approvedHash, 'content changed after approval'),
      ],
    },
    { from: 'scheduled', event: 'unschedule', to: 'approved', roles: PUBLISHERS },
    { from: 'scheduled', event: 'start', to: 'publishing', roles: SYS },
    { from: 'publishing', event: 'complete', to: 'published', roles: SYS },
    { from: 'publishing', event: 'partial', to: 'partially_published', roles: SYS },
    { from: 'publishing', event: 'fail', to: 'failed', roles: SYS },
    { from: ['failed', 'partially_published'], event: 'retry', to: 'scheduled', roles: [...PUBLISHERS, 'system'] },
  ],
};

/** Post content is editable only before approval. */
export const POST_EDITABLE: readonly PostState[] = ['draft', 'changes_requested'];

/* ---------------------------------------------------------- PLATFORM RULES */

export const NETWORKS = ['facebook', 'instagram', 'youtube', 'tiktok', 'test'] as const;
export type Network = (typeof NETWORKS)[number];

export interface MediaItem {
  type: 'image' | 'video';
  mime?: string;
  durationS?: number | null;
  sizeBytes?: number;
}

export interface PostDraft {
  text: string;
  title?: string;
  firstComment?: string;
  media: MediaItem[];
  aiGenerated?: boolean;
}

export interface RuleCtx {
  /** Posts this account already published through the API in the last 24h. */
  postsLast24h?: number;
  tiktokAudited?: boolean;
}

export interface RuleResult {
  errors: string[];
  warnings: string[];
}

export const LIMITS = {
  facebook: { text: 63206 },
  instagram: { text: 2200, hashtags: 30, mentions: 20, media: 10, videoMinS: 3, videoMaxS: 900, per24h: 100 },
  youtube: { title: 100, text: 5000, shortsMaxS: 180 },
  tiktok: { text: 2200, videoMaxS: 600, photos: 35 },
  test: { text: 5000 },
} as const;

const count = (re: RegExp, s: string) => (s.match(re) ?? []).length;

/** Pure pre-flight check against 2026 API rules. Errors block submit/approve; warnings inform. */
export function checkPost(network: Network, p: PostDraft, ctx: RuleCtx = {}): RuleResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const text = p.text ?? '';
  const videos = p.media.filter((m) => m.type === 'video');
  const images = p.media.filter((m) => m.type === 'image');
  const tooLong = (max: number, what = 'caption') => text.length > max && errors.push(`${what} is ${text.length} chars (max ${max})`);

  switch (network) {
    case 'facebook':
      tooLong(LIMITS.facebook.text);
      if (!text.trim() && p.media.length === 0) errors.push('text or media required');
      if (videos.length > 1) errors.push('one video per Facebook post');
      if (videos.length && images.length) errors.push('do not mix photos and video on Facebook');
      break;
    case 'instagram': {
      const L = LIMITS.instagram;
      if (p.media.length === 0) errors.push('Instagram needs an image or video');
      if (p.media.length > L.media) errors.push(`max ${L.media} items in a carousel`);
      tooLong(L.text);
      if (count(/#[\p{L}\p{M}\p{N}_]+/gu, text) > L.hashtags) errors.push(`max ${L.hashtags} hashtags`);
      if (count(/@[\w.]+/g, text) > L.mentions) errors.push(`max ${L.mentions} @mentions`);
      for (const v of videos) {
        if (v.durationS != null && v.durationS < L.videoMinS) errors.push(`reel shorter than ${L.videoMinS}s`);
        if (v.durationS != null && v.durationS > L.videoMaxS) errors.push(`reel longer than ${L.videoMaxS / 60} min`);
        if (v.durationS == null) warnings.push('video length unknown: Instagram allows 3s to 15 min');
      }
      for (const i of images) if (i.mime && i.mime !== 'image/jpeg') warnings.push('Instagram API accepts JPEG images only; it will be converted or fail');
      if ((ctx.postsLast24h ?? 0) >= L.per24h) errors.push(`account reached ${L.per24h} API posts in 24h`);
      else if ((ctx.postsLast24h ?? 0) >= L.per24h - 10) warnings.push(`close to the ${L.per24h} posts/24h limit`);
      break;
    }
    case 'youtube': {
      const L = LIMITS.youtube;
      if (videos.length !== 1 || images.length) errors.push('YouTube needs exactly one video');
      const title = (p.title ?? '').trim();
      if (!title) errors.push('YouTube title required');
      if (title.length > L.title) errors.push(`title is ${title.length} chars (max ${L.title})`);
      if (/[<>]/.test(title) || /[<>]/.test(text)) errors.push('YouTube does not allow < or > in title/description');
      tooLong(L.text, 'description');
      const v = videos[0];
      if (v?.durationS != null && v.durationS <= L.shortsMaxS) warnings.push('vertical video up to 3 min will show as a Short');
      break;
    }
    case 'tiktok': {
      const L = LIMITS.tiktok;
      if (videos.length > 1) errors.push('one video per TikTok post');
      if (videos.length && images.length) errors.push('do not mix photos and video on TikTok');
      if (!videos.length && !images.length) errors.push('TikTok needs a video or photos');
      if (images.length > L.photos) errors.push(`max ${L.photos} photos`);
      tooLong(L.text);
      for (const v of videos) if (v.durationS != null && v.durationS > L.videoMaxS) errors.push(`video longer than ${L.videoMaxS / 60} min`);
      if (!ctx.tiktokAudited) warnings.push('TikTok app audit not passed: posts will be private (SELF_ONLY)');
      break;
    }
    case 'test':
      tooLong(LIMITS.test.text);
      break;
  }
  if (p.aiGenerated && network !== 'test') warnings.push('AI-generated: the AI content label will be set where the platform API supports it');
  if (p.firstComment && network !== 'facebook' && network !== 'instagram') warnings.push('first comment is only posted on Facebook and Instagram');
  return { errors, warnings };
}

/* ------------------------------------------------------- BEST TIME TO POST */

/** Bangladesh evening + lunch peaks when there is no history (local hours, UTC+6). */
export const DEFAULT_BEST_HOURS = [21, 20, 13] as const;

export interface HistoryPoint {
  publishedAt: Date;
  engagement: number;
  reach?: number;
}

/**
 * Rank local hours by mean engagement rate of past posts (min 3 posts per hour bucket),
 * falling back to DEFAULT_BEST_HOURS. tzOffsetMin = +360 for Asia/Dhaka.
 */
export function bestHours(history: HistoryPoint[], tzOffsetMin = 360, top = 3): number[] {
  const buckets = new Map<number, number[]>();
  for (const h of history) {
    const local = new Date(h.publishedAt.getTime() + tzOffsetMin * 60_000).getUTCHours();
    const rate = h.reach && h.reach > 0 ? h.engagement / h.reach : h.engagement;
    buckets.set(local, [...(buckets.get(local) ?? []), rate]);
  }
  const ranked = [...buckets.entries()]
    .filter(([, v]) => v.length >= 3)
    .map(([hour, v]) => ({ hour, mean: v.reduce((a, b) => a + b, 0) / v.length }))
    .sort((a, b) => b.mean - a.mean || a.hour - b.hour)
    .map((x) => x.hour);
  const out = [...ranked];
  for (const d of DEFAULT_BEST_HOURS) if (!out.includes(d)) out.push(d);
  return out.slice(0, top);
}

/** Next instant (>= now + 15 min) that falls on one of the given local hours. */
export function nextSlot(now: Date, hours: readonly number[], tzOffsetMin = 360): Date {
  const minStart = now.getTime() + 15 * 60_000;
  let best: number | null = null;
  for (let day = 0; day < 3; day++) {
    for (const h of hours) {
      const local = new Date(now.getTime() + tzOffsetMin * 60_000);
      local.setUTCHours(h, 0, 0, 0);
      const t = local.getTime() - tzOffsetMin * 60_000 + day * 86_400_000;
      if (t >= minStart && (best === null || t < best)) best = t;
    }
  }
  return new Date(best ?? minStart);
}

/** Stable hash input for the approval lock (caller hashes with sha256). */
export function postContentKey(p: { text: string; title?: string | null; firstComment?: string | null; media: { key: string }[]; targets: { accountId: string; text?: string | null }[] }) {
  return JSON.stringify({
    t: p.text,
    ti: p.title ?? '',
    fc: p.firstComment ?? '',
    m: p.media.map((m) => m.key),
    tg: [...p.targets].sort((a, b) => a.accountId.localeCompare(b.accountId)).map((x) => [x.accountId, x.text ?? '']),
  });
}
