'use client';
import { useEffect, useState } from 'react';
import { Icon } from './Icon';

type Mode = 'light' | 'dark' | 'system';
const KEY = 'ams-theme';

/** Applied in <head> before paint so there is no light flash in dark mode. */
export const themeBootScript = `(function(){try{var m=localStorage.getItem('${KEY}')||'system';var d=m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}})()`;

function apply(m: Mode) {
  const d = m === 'dark' || (m === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', d);
}

/** Segmented light / dark / system switch. */
export function ThemeToggle({ bn }: { bn: boolean }) {
  const [mode, setMode] = useState<Mode>('system');
  useEffect(() => {
    setMode((localStorage.getItem(KEY) as Mode) || 'system');
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => (localStorage.getItem(KEY) || 'system') === 'system' && apply('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const opts: [Mode, string, string][] = [
    ['light', 'sun', bn ? 'লাইট' : 'Light'],
    ['dark', 'moon', bn ? 'ডার্ক' : 'Dark'],
    ['system', 'monitor', bn ? 'সিস্টেম' : 'System'],
  ];
  return (
    <div role="radiogroup" aria-label={bn ? 'থিম' : 'Theme'} className="inline-flex rounded-lg p-0.5" style={{ background: 'var(--surface-3)' }}>
      {opts.map(([m, icon, label]) => {
        const on = mode === m;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={on}
            title={label}
            aria-label={label}
            onClick={() => {
              localStorage.setItem(KEY, m);
              setMode(m);
              apply(m);
            }}
            className="grid h-7 w-7 place-items-center rounded-md"
            style={on ? { background: 'var(--surface)', color: 'var(--text)', boxShadow: 'var(--shadow)' } : { color: 'var(--muted)' }}
          >
            <Icon name={icon} size={15} />
          </button>
        );
      })}
    </div>
  );
}
