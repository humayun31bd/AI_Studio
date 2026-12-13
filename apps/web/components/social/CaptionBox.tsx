'use client';
import { useState } from 'react';

const LIMITS = [
  ['Instagram', 2200],
  ['TikTok', 2200],
  ['YouTube', 5000],
  ['Facebook', 63206],
] as const;

/** Caption textarea with live per-network length and hashtag counters. */
export function CaptionBox({ name, defaultValue, label, disabled, rows = 6 }: { name: string; defaultValue?: string; label: string; disabled?: boolean; rows?: number }) {
  const [v, setV] = useState(defaultValue ?? '');
  const tags = (v.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? []).length;
  return (
    <label className="block">
      <span className="label">{label}</span>
      <textarea className="input w-full" name={name} rows={rows} value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} />
      <span className="mt-1 flex flex-wrap gap-2 text-xs" aria-live="polite">
        {LIMITS.map(([n, max]) => (
          <span key={n} className={v.length > max ? 'font-semibold text-red-700' : 'text-slate-500'}>{n} {v.length}/{max}</span>
        ))}
        <span className={tags > 30 ? 'font-semibold text-red-700' : 'text-slate-500'}># {tags}/30 (IG)</span>
      </span>
    </label>
  );
}
