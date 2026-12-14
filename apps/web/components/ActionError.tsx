'use client';
import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** Banner for server action results: ?err=... (red, stays) or ?ok=... (green, fades after 5s). */
export function ActionError({ bn }: { bn: boolean }) {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const err = sp.get('err');
  const ok = sp.get('ok');
  const close = () => {
    const q = new URLSearchParams(sp.toString());
    q.delete('err');
    q.delete('ok');
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
  useEffect(() => {
    if (!ok || err) return;
    const t = setTimeout(close, 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ok, err]);
  if (!err && !ok) return null;
  const bad = !!err;
  return (
    <div
      role={bad ? 'alert' : 'status'}
      className={`card mb-4 flex items-start gap-3 text-sm ${bad ? 'border-red-300 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200' : 'border-green-300 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-200'}`}
    >
      <span aria-hidden>{bad ? '⚠' : '✓'}</span>
      <span className="flex-1">{err ?? ok}</span>
      <button type="button" onClick={close} className="text-xs underline">{bn ? 'বন্ধ' : 'Dismiss'}</button>
    </div>
  );
}
