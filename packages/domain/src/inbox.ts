/**
 * Unified inbox + monthly client report rules (roadmap step 4). Pure functions only.
 */

export const INBOX_PROVIDERS = ['facebook', 'instagram', 'youtube', 'whatsapp', 'test'] as const;
export type InboxProvider = (typeof INBOX_PROVIDERS)[number];
export type ThreadKind = 'comment' | 'dm';
export const THREAD_STATUSES = ['open', 'pending', 'closed'] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

/** Max reply length per channel (characters). */
export const REPLY_LIMIT: Record<InboxProvider, number> = { facebook: 8000, instagram: 1000, youtube: 10000, whatsapp: 4096, test: 5000 };

/**
 * Messenger, Instagram DM and WhatsApp only allow free-form replies within 24h of the customer's
 * last message (WhatsApp needs an approved template after that). Comments can be answered any time.
 */
export function replyWindow(provider: InboxProvider, kind: ThreadKind, lastInboundAt: Date | null, now = new Date()): { open: boolean; closesAt: Date | null } {
  if (kind === 'comment' || provider === 'test' || provider === 'youtube') return { open: true, closesAt: null };
  if (!lastInboundAt) return { open: false, closesAt: null };
  const closesAt = new Date(lastInboundAt.getTime() + 24 * 3600_000);
  return { open: now < closesAt, closesAt };
}

export function checkReply(provider: InboxProvider, kind: ThreadKind, text: string, lastInboundAt: Date | null, now = new Date()): string[] {
  const errs: string[] = [];
  const t = text.trim();
  if (!t) errs.push('reply is empty');
  if (t.length > REPLY_LIMIT[provider]) errs.push(`reply is ${t.length} chars, ${provider} allows ${REPLY_LIMIT[provider]}`);
  if (!replyWindow(provider, kind, lastInboundAt, now).open) errs.push('24-hour reply window is closed (customer must message again first)');
  return errs;
}

/** First-response SLA in minutes by priority (business hours are not modelled). */
export const SLA_MIN: Record<string, number> = { high: 30, normal: 120, low: 480 };

export function slaState(firstInboundAt: Date, firstResponseAt: Date | null, priority = 'normal', now = new Date()): { dueAt: Date; breached: boolean; minutesLeft: number } {
  const dueAt = new Date(firstInboundAt.getTime() + (SLA_MIN[priority] ?? SLA_MIN.normal!) * 60_000);
  const ref = firstResponseAt ?? now;
  return { dueAt, breached: ref > dueAt, minutesLeft: Math.round((dueAt.getTime() - now.getTime()) / 60_000) };
}

/** A new inbound message reopens a closed/pending thread. Outbound replies set it pending. */
export function nextStatus(cur: ThreadStatus, event: 'inbound' | 'reply' | 'close' | 'reopen'): ThreadStatus {
  if (event === 'inbound') return 'open';
  if (event === 'reply') return cur === 'closed' ? 'closed' : 'pending';
  if (event === 'close') return 'closed';
  return 'open';
}

/** Very small keyword triage so urgent complaints surface first (AI can refine later). */
const URGENT = ['refund', 'scam', 'fraud', 'complain', 'complaint', 'worst', 'angry', 'cheat', 'টাকা ফেরত', 'প্রতারণা', 'অভিযোগ', 'বাজে', 'ঠকানো', 'ফেরত চাই'];
const QUESTION = ['price', 'how much', 'available', 'order', 'delivery', 'দাম', 'কত', 'অর্ডার', 'ডেলিভারি', 'পাওয়া যাবে', '?', '？'];
export function triage(text: string): { priority: 'high' | 'normal' | 'low'; tags: string[] } {
  const t = text.toLowerCase();
  const tags: string[] = [];
  if (URGENT.some((w) => t.includes(w))) tags.push('complaint');
  if (QUESTION.some((w) => t.includes(w))) tags.push('question');
  if (/(https?:\/\/|www\.)/.test(t) && t.length < 60 && !tags.length) tags.push('spam?');
  return { priority: tags.includes('complaint') ? 'high' : tags.includes('spam?') ? 'low' : 'normal', tags };
}

/* ------------------------------------------------------------ month report */

/** 'YYYY-MM' of the month before `now` (reports are made for the finished month). */
export function previousMonth(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

export function monthRange(month: string): { from: Date; to: Date } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error(`bad month ${month}`);
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
}

export interface ReportPost {
  id: string;
  name: string;
  network: string;
  publishedAt: string;
  url?: string | null;
  views: number;
  reach: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
}

export interface ReportInput {
  month: string;
  posts: ReportPost[];
  inbox: { threads: number; replied: number; firstResponseMins: number[]; breached: number };
  jobs: { delivered: number; inProgress: number };
  previous?: { views: number; engagement: number; posts: number } | null;
}

const eng = (p: ReportPost) => p.likes + p.comments + p.shares + p.saves;
const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
};

/** Numbers shown in the report; the AI only writes prose about these, never new numbers. */
export function buildReport(i: ReportInput) {
  const views = i.posts.reduce((a, p) => a + p.views, 0);
  const reach = i.posts.reduce((a, p) => a + p.reach, 0);
  const engagement = i.posts.reduce((a, p) => a + eng(p), 0);
  const byNetwork: Record<string, { posts: number; views: number; engagement: number }> = {};
  for (const p of i.posts) {
    const n = (byNetwork[p.network] ??= { posts: 0, views: 0, engagement: 0 });
    n.posts++;
    n.views += p.views;
    n.engagement += eng(p);
  }
  const top = [...i.posts].sort((a, b) => eng(b) - eng(a) || b.views - a.views).slice(0, 5);
  return {
    month: i.month,
    totals: {
      posts: i.posts.length,
      views,
      reach,
      engagement,
      engagementRate: reach ? Math.round((engagement / reach) * 10000) / 100 : null,
    },
    change: i.previous ? { views: pct(views, i.previous.views), engagement: pct(engagement, i.previous.engagement), posts: pct(i.posts.length, i.previous.posts) } : null,
    byNetwork,
    top,
    inbox: {
      threads: i.inbox.threads,
      replied: i.inbox.replied,
      replyRate: i.inbox.threads ? Math.round((i.inbox.replied / i.inbox.threads) * 100) : null,
      medianFirstResponseMins: median(i.inbox.firstResponseMins),
      slaBreached: i.inbox.breached,
    },
    jobs: i.jobs,
  };
}
export type ReportData = ReturnType<typeof buildReport>;
