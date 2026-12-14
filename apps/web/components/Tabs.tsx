import Link from 'next/link';

/** URL-driven tabs (?tab=key): server rendered, links keep other query params out on purpose. */
export function Tabs({ tabs, current, base }: { tabs: { key: string; label: string; badge?: number }[]; current: string; base: string }) {
  return (
    <nav role="tablist" className="flex gap-1 overflow-x-auto border-b" style={{ borderColor: 'var(--border)' }}>
      {tabs.map((t) => {
        const on = t.key === current;
        return (
          <Link
            key={t.key}
            role="tab"
            aria-selected={on}
            href={t.key === tabs[0]!.key ? base : `${base}?tab=${t.key}`}
            className="-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2 text-sm no-underline"
            style={on ? { borderColor: 'var(--accent)', color: 'var(--text)', fontWeight: 600 } : { borderColor: 'transparent', color: 'var(--muted)' }}
          >
            {t.label}
            {!!t.badge && <span className="count">{t.badge}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
