'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from './Icon';

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  badge?: number;
}
export interface NavGroup {
  id?: string;
  title: string;
  items: NavItem[];
}

/** Brand mark: ink tile with a serif monogram. */
export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center rounded-[8px]"
      style={{ width: size, height: size, background: 'var(--text)', color: 'var(--bg)', fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: size * 0.58, lineHeight: 1, fontStyle: 'italic' }}
    >
      a
    </span>
  );
}

/**
 * App sidebar: grouped links, current page marked, collapsible to icons on desktop (remembered),
 * slide-in drawer on mobile (Esc closes).
 */
export function Sidebar({ groups, bn, brand, home, user }: { groups: NavGroup[]; bn: boolean; brand: string; home: string; user?: { name: string; role: string } }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => setCollapsed(localStorage.getItem('ams-sidebar') === '1'), []);
  // folded groups, remembered per browser
  const [folded, setFolded] = useState<string[]>([]);
  useEffect(() => {
    try {
      setFolded(JSON.parse(localStorage.getItem('ams-sidebar-folded') ?? '[]'));
    } catch {
      /* ignore */
    }
  }, []);
  const fold = (k: string) => {
    const next = folded.includes(k) ? folded.filter((x) => x !== k) : [...folded, k];
    setFolded(next);
    localStorage.setItem('ams-sidebar-folded', JSON.stringify(next));
  };
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  // longest matching href wins, so /studio/social/accounts does not also mark /studio
  const all = groups.flatMap((g) => g.items.map((i) => i.href));
  const active = all.filter((h) => path === h || path.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];

  const toggle = () => {
    const c = !collapsed;
    setCollapsed(c);
    localStorage.setItem('ams-sidebar', c ? '1' : '0');
  };
  const initials = (user?.name ?? '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  const head = (mini: boolean, close?: () => void) => (
    <div className={`flex h-14 shrink-0 items-center gap-2.5 px-4 ${mini ? 'justify-center px-0' : ''}`}>
      <Link href={home} className="flex min-w-0 items-center gap-2.5 no-underline" aria-label={brand}>
        <BrandMark />
        {!mini && <span className="truncate text-[15px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>{brand}</span>}
      </Link>
      {close && (
        <button type="button" onClick={close} className="ml-auto rounded-md p-1.5" style={{ color: 'var(--muted)' }} aria-label={bn ? 'বন্ধ' : 'Close'}>
          <Icon name="x" />
        </button>
      )}
    </div>
  );

  const nav = (mini: boolean) => (
    <nav aria-label={bn ? 'মেনু' : 'Menu'} className={`flex-1 space-y-6 overflow-y-auto pb-6 pt-2 ${mini ? 'px-2' : 'px-3'}`}>
      {groups.map((g) => {
        const k = g.id ?? g.title;
        const hasActive = g.items.some((i) => i.href === active);
        const shut = !mini && folded.includes(k) && !hasActive;
        const badge = g.items.reduce((t, i) => t + (i.badge ?? 0), 0);
        return (
        <div key={k}>
          {mini ? (
            <div className="mx-2 mb-2 h-px" style={{ background: 'var(--border)' }} />
          ) : (
            <button
              type="button"
              onClick={() => fold(k)}
              aria-expanded={!shut}
              className="eyebrow flex w-full items-center gap-1 rounded px-2 pb-2 text-left hover:opacity-80"
            >
              <span className="flex-1">{g.title}</span>
              {shut && badge > 0 && <span className="count">{badge > 99 ? '99+' : badge}</span>}
              <span className={`transition-transform ${shut ? '-rotate-90' : ''}`} aria-hidden="true">
                <Icon name="chevronR" size={12} strokeWidth={2} className="rotate-90" />
              </span>
            </button>
          )}
          {!shut && (
          <ul className="space-y-px">
            {g.items.map((i) => {
              const on = i.href === active;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    title={mini ? i.label : undefined}
                    aria-current={on ? 'page' : undefined}
                    className={`relative flex items-center gap-3 rounded-lg px-2 py-[7px] text-[13.5px] no-underline hover:bg-[var(--surface-3)] ${mini ? 'justify-center' : ''}`}
                    style={on ? { background: 'var(--surface)', color: 'var(--text)', fontWeight: 600, boxShadow: 'var(--shadow), 0 0 0 1px var(--border)' } : { color: 'var(--text-2)' }}
                  >
                    <span style={{ color: on ? 'var(--accent)' : 'var(--muted)' }} className="shrink-0">
                      <Icon name={i.icon} size={18} strokeWidth={on ? 2 : 1.75} />
                    </span>
                    {!mini && <span className="flex-1 truncate">{i.label}</span>}
                    {!!i.badge && <span className={`count ${mini ? 'absolute -right-0.5 -top-0.5' : ''}`}>{i.badge > 99 ? '99+' : i.badge}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
          )}
        </div>
        );
      })}
    </nav>
  );

  const foot = (mini: boolean) =>
    user && (
      <div className={`flex shrink-0 items-center gap-2.5 px-4 py-3 ${mini ? 'justify-center px-0' : ''}`} style={{ borderTop: '1px solid var(--border)' }}>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold" style={{ background: 'var(--clay-soft)', color: 'var(--clay)' }} title={user.name}>{initials}</span>
        {!mini && (
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-[13px] font-semibold" style={{ color: 'var(--text)' }}>{user.name}</span>
            <span className="block truncate text-[11.5px]" style={{ color: 'var(--muted)' }}>{user.role}</span>
          </span>
        )}
      </div>
    );

  const panelStyle = { background: 'var(--surface-2)', borderRight: '1px solid var(--border)' } as const;

  return (
    <>
      <button
        type="button"
        className="fixed left-3 top-2.5 z-40 grid h-9 w-9 place-items-center rounded-lg lg:hidden print:hidden"
        style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--text-2)' }}
        aria-label={bn ? 'মেনু খুলুন' : 'Open menu'}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Icon name="menu" />
      </button>
      <div className={`fixed inset-0 z-40 transition-opacity lg:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} style={{ background: 'rgb(29 26 22 / .35)' }} onClick={() => setOpen(false)} aria-hidden="true" />
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col transition-transform duration-300 ease-out lg:hidden print:hidden ${open ? 'translate-x-0' : '-translate-x-full'}`} style={{ ...panelStyle, boxShadow: 'var(--shadow-lg)' }} aria-hidden={!open}>
        {head(false, () => setOpen(false))}
        {nav(false)}
        {foot(false)}
      </aside>

      <aside className={`group/side sticky top-0 hidden h-screen shrink-0 flex-col transition-[width] duration-200 lg:flex print:hidden ${collapsed ? 'w-[68px]' : 'w-[248px]'}`} style={panelStyle}>
        {head(collapsed)}
        {nav(collapsed)}
        {foot(collapsed)}
        <button
          type="button"
          onClick={toggle}
          className="absolute -right-3 top-[58px] grid h-6 w-6 place-items-center rounded-full opacity-0 transition-opacity focus:opacity-100 group-hover/side:opacity-100"
          style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--muted)' }}
          aria-label={collapsed ? (bn ? 'মেনু বড় করুন' : 'Expand menu') : bn ? 'মেনু ছোট করুন' : 'Collapse menu'}
        >
          <Icon name={collapsed ? 'chevronR' : 'chevronL'} size={14} strokeWidth={2} />
        </button>
      </aside>
    </>
  );
}
