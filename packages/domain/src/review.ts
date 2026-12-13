import type { JobEvent, JobState } from './state/machines';

/**
 * Review rules (roadmap step 2). Pure functions; DB code lives in apps/web/lib/review.ts.
 * A job in a review.* stage gets one review round per asset version for that stage's kind.
 * When every asset's current version is approved in the current kind, the job moves on.
 */
export type ReviewKind = 'qa' | 'internal' | 'client';

export const REVIEW_KIND_BY_STATE: Partial<Record<JobState, ReviewKind>> = {
  'review.qa': 'qa',
  'review.internal_review': 'internal',
  'review.client_review': 'client',
};

export const roundKindFor = (state: string): ReviewKind | null => REVIEW_KIND_BY_STATE[state as JobState] ?? null;

/** Job event fired when all current versions pass this kind of review. */
export function approvalEvent(kind: ReviewKind, internalJob: boolean): JobEvent {
  if (kind === 'qa') return 'qa.passed';
  if (kind === 'internal') return internalJob ? 'internal.final_approved' : 'internal.approved';
  return 'client.approved';
}

/** Roles allowed to decide a round of each kind (mirrors the job machine edges). */
export const REVIEW_DECIDERS: Record<ReviewKind, string[]> = {
  qa: ['reviewer', 'admin'],
  internal: ['approver', 'admin'],
  client: ['client'],
};

export const canDecide = (kind: ReviewKind, roles: readonly string[]) => roles.some((r) => REVIEW_DECIDERS[kind].includes(r));

/** Who may comment: staff on any round, clients only on client rounds. */
export const canComment = (kind: ReviewKind, roles: readonly string[]) =>
  kind === 'client' ? true : roles.some((r) => r !== 'client' && r !== 'author');

/**
 * New versions may be uploaded only while producing or after changes were requested.
 * Once review starts the file under review is fixed; after client approval it is locked for good.
 */
export function canUploadVersion(state: string): boolean {
  return state.startsWith('production.') || state === 'review.changes_requested';
}

/** Changes need a reason: a note, or at least one open comment in the round. */
export function decisionReasons(decision: 'approve' | 'changes', openComments: number, note?: string): string[] {
  if (decision === 'changes' && openComments === 0 && !note?.trim()) return ['add a comment or note explaining the changes'];
  return [];
}

/** True when every asset has a current version and each one is approved. */
export function allApproved(assets: { currentVersionId: string | null }[], approvedVersionIds: ReadonlySet<string>): boolean {
  return assets.length > 0 && assets.every((a) => !!a.currentVersionId && approvedVersionIds.has(a.currentVersionId));
}

/** 83456 -> "01:23.4"; hours shown only when needed. */
export function formatTimecode(ms: number): string {
  const t = Math.max(0, Math.round(ms / 100)) / 10;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = (t % 60).toFixed(1).padStart(4, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${String(m).padStart(2, '0')}:${s}`;
}

/** "1:23.4" / "01:02:03" / "45" -> ms, null when invalid. */
export function parseTimecode(v: string): number | null {
  const p = v.trim().split(':');
  if (!p.length || p.length > 3 || p.some((x) => !/^\d+(\.\d+)?$/.test(x))) return null;
  const n = p.map(Number);
  const sec = n.reduce((acc, x) => acc * 60 + x, 0);
  return Math.round(sec * 1000);
}

/** Delivery link lifetime in days, clamped 1..90. */
export const deliveryDays = (d: unknown) => {
  const n = Number(d);
  return Number.isFinite(n) && String(d).trim() !== '' ? Math.min(90, Math.max(1, Math.round(n))) : 7;
};
