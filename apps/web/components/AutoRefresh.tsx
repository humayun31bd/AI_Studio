'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Re-renders the server component every N seconds. */
export function AutoRefresh({ seconds, label }: { seconds: number; label: string }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return <span className="badge text-xs" aria-live="off">{label}</span>;
}
