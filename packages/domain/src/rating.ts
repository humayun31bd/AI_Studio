export interface RatingInput {
  raterType: 'report_to' | 'client';
  quality: number;
  timeliness: number;
  communication: number;
  createdAt: Date;
}

export const RATING_WEIGHTS = { report_to: 0.7, client: 0.3 } as const; // TODO open question: confirm weights

function avg(r: RatingInput) {
  return (r.quality + r.timeliness + r.communication) / 3;
}

/** Weighted rolling 90-day rating (spec 2a "Score"). Returns null if no ratings. */
export function computeUserRating(ratings: RatingInput[], now: Date, windowDays = 90): number | null {
  const since = now.getTime() - windowDays * 86_400_000;
  const recent = ratings.filter((r) => r.createdAt.getTime() >= since);
  const byType = (t: RatingInput['raterType']) => recent.filter((r) => r.raterType === t);
  const rt = byType('report_to');
  const cl = byType('client');
  const mean = (xs: RatingInput[]) => xs.reduce((s, r) => s + avg(r), 0) / xs.length;
  if (!rt.length && !cl.length) return null;
  if (!cl.length) return round2(mean(rt));
  if (!rt.length) return round2(mean(cl));
  return round2(mean(rt) * RATING_WEIGHTS.report_to + mean(cl) * RATING_WEIGHTS.client);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function validateRating(r: Pick<RatingInput, 'quality' | 'timeliness' | 'communication'>) {
  for (const v of [r.quality, r.timeliness, r.communication]) {
    if (!Number.isInteger(v) || v < 1 || v > 5) throw new Error('Rating values must be integers 1-5');
  }
}

/** Deterministic assignment score (spec Prompt 4: SQL score first, LLM only adds a reason). */
export interface Candidate {
  userId: string;
  skillTags: string[];
  languages: string[];
  openHoursThisWeek: number;
  weeklyCapacity: number;
  rating: number | null;
  availableBeforeDue: boolean;
}

export function scoreCandidate(c: Candidate, need: { skills: string[]; languages: string[] }): number {
  const skill = need.skills.length ? need.skills.filter((s) => c.skillTags.includes(s)).length / need.skills.length : 1;
  const lang = need.languages.length
    ? need.languages.filter((l) => c.languages.includes(l)).length / need.languages.length
    : 1;
  const load = c.weeklyCapacity > 0 ? Math.max(0, 1 - c.openHoursThisWeek / c.weeklyCapacity) : 0;
  const rating = (c.rating ?? 3) / 5;
  const avail = c.availableBeforeDue ? 1 : 0;
  return Math.round((skill * 35 + lang * 20 + load * 20 + rating * 15 + avail * 10) * 100) / 100;
}

export function rankCandidates(cs: Candidate[], need: { skills: string[]; languages: string[] }, top = 5) {
  return cs
    .map((c) => ({ userId: c.userId, score: scoreCandidate(c, need) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, top);
}
