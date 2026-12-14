'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/** Shows a server action error passed back as ?err=... and lets the user dismiss it. */
export function ActionError({ bn }: { bn: boolean }) {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const err = sp.get('err');
  if (!err) return null;
  const close = () => {
    const q = new URLSearchParams(sp.toString());
    q.delete('err');
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
  return (
    <div role="alert" className="card mb-4 flex items-start gap-3 border-red-300 bg-red-50 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
      <span className="flex-1">{err}</span>
      <button type="button" onClick={close} className="text-xs underline">{bn ? 'বন্ধ' : 'Dismiss'}</button>
    </div>
  );
}
