'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

export interface CalPost {
  id: string;
  name: string;
  time: string;
  day: string;
  status: string;
  statusText: string;
  statusClass: string;
  nets: string[];
  client: string;
  movable: boolean;
}

/** Month grid with native drag-and-drop to move a post to another day (time is kept). */
export function CalendarGrid({ locale, days, posts, today, move, weekdays }: {
  locale: string;
  days: { iso: string; inMonth: boolean }[];
  posts: CalPost[];
  today: string;
  weekdays: string[];
  move: (postId: string, isoDate: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onDrop = (iso: string, e: React.DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData('text/post-id');
    if (!id) return;
    if (iso < today) {
      setError(locale === 'bn' ? 'অতীতের তারিখে সরানো যাবে না' : 'Cannot move into the past');
      return;
    }
    start(async () => {
      const r = await move(id, iso);
      setError(r.ok ? null : r.error ?? 'error');
      router.refresh();
    });
  };

  return (
    <div>
      {error && <p role="alert" className="mb-2 rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <div className={`grid grid-cols-7 gap-1 text-xs ${pending ? 'opacity-60' : ''}`} aria-busy={pending}>
        {weekdays.map((w) => <div key={w} className="p-1 text-center font-semibold text-slate-500">{w}</div>)}
        {days.map((d) => {
          const list = posts.filter((p) => p.day === d.iso);
          return (
            <div
              key={d.iso}
              onDragOver={(e) => { e.preventDefault(); setOver(d.iso); }}
              onDragLeave={() => setOver((o) => (o === d.iso ? null : o))}
              onDrop={(e) => onDrop(d.iso, e)}
              className={`min-h-24 rounded border p-1 ${d.inMonth ? 'bg-white' : 'bg-slate-50 text-slate-400'} ${d.iso === today ? 'border-teal-600' : 'border-slate-200'} ${over === d.iso ? 'ring-2 ring-teal-500' : ''}`}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className={d.iso === today ? 'font-bold text-teal-700' : ''}>{Number(d.iso.slice(8))}</span>
                {d.iso >= today && d.inMonth && (
                  <Link href={`/${locale}/studio/social/new?date=${d.iso}`} className="text-slate-400 hover:text-teal-700" aria-label={`new post ${d.iso}`}>+</Link>
                )}
              </div>
              <ul className="space-y-1">
                {list.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/${locale}/studio/social/${p.id}`}
                      draggable={p.movable}
                      onDragStart={(e) => e.dataTransfer.setData('text/post-id', p.id)}
                      className={`block truncate rounded px-1 py-0.5 ${p.statusClass} ${p.movable ? 'cursor-grab' : ''}`}
                      title={`${p.time} ${p.name} · ${p.client} · ${p.statusText} · ${p.nets.join(', ')}`}
                    >
                      {p.time} {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
