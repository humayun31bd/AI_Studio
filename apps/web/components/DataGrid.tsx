'use client';
import Link from 'next/link';
import { useMemo, useState, useEffect, type ReactNode } from 'react';
import { Icon } from './Icon';

export type Val = string | number | null | undefined;

export interface GridColumn {
  key: string;
  label: string;
  /** default true */
  sortable?: boolean;
  /** show a dropdown filter built from the distinct values of this column */
  filter?: boolean;
  align?: 'left' | 'right' | 'center';
  /** hidden below md to keep phones readable */
  hideSm?: boolean;
  /** column is not searched / exported (action buttons) */
  actions?: boolean;
}

export interface GridRow {
  id: string;
  /** plain values used for search, sort, filter and CSV export */
  values: Record<string, Val>;
  /** optional rich cell content (links, badges, forms); falls back to the value */
  cells?: Record<string, ReactNode>;
  /** whole-row link (first column becomes a link) */
  href?: string;
  /** greyed out (archived, rejected...) */
  muted?: boolean;
}

/** Labels for filter values (e.g. status keys -> Bangla). */
export type FilterLabels = Record<string, Record<string, string>>;

const norm = (v: Val) => (v == null ? '' : String(v)).toLowerCase();
// Bangla digits -> ASCII so "১২" finds "12" and back
const BN = '০১২৩৪৫৬৭৮৯';
const asciiDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));

/**
 * Reusable data grid: search box, Add button and per-column filters on top,
 * click-to-sort headers, paging, CSV export. State is kept in the URL so links and back work.
 * Data is passed in from a server component; rich cells (forms, links) are allowed.
 */
export function DataGrid(props: {
  id?: string;
  title: string;
  bn: boolean;
  columns: GridColumn[];
  rows: GridRow[];
  addLabel?: string;
  /** rendered in a panel when "Add" is clicked (server forms work here) */
  addForm?: ReactNode;
  /** open the add panel initially (e.g. empty list) */
  addOpen?: boolean;
  /** extra toolbar content (totals, links) */
  toolbar?: ReactNode;
  /** content between toolbar and table (summaries) */
  children?: ReactNode;
  filterLabels?: FilterLabels;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  pageSize?: number;
  empty?: string;
  exportName?: string;
}) {
  const { bn, columns, rows } = props;
  const T = (en: string, b: string) => (bn ? b : en);
  const p = props.id ? `${props.id}.` : '';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(props.defaultSort ?? null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(props.pageSize ?? 25);
  const [adding, setAdding] = useState(!!props.addOpen);

  // read initial state from URL once
  useEffect(() => {
    const u = new URLSearchParams(location.search);
    if (u.get(`${p}q`)) setQ(u.get(`${p}q`)!);
    const s = u.get(`${p}sort`);
    if (s) {
      const [key, dir] = s.split(':');
      if (key) setSort({ key, dir: dir === 'desc' ? 'desc' : 'asc' });
    }
    const f: Record<string, string> = {};
    for (const c of columns) if (c.filter && u.get(`${p}f.${c.key}`)) f[c.key] = u.get(`${p}f.${c.key}`)!;
    setFilters(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // write state back to URL (no navigation)
  useEffect(() => {
    const u = new URLSearchParams(location.search);
    const set = (k: string, v: string | null) => (v ? u.set(k, v) : u.delete(k));
    set(`${p}q`, q || null);
    set(`${p}sort`, sort ? `${sort.key}:${sort.dir}` : null);
    for (const c of columns) if (c.filter) set(`${p}f.${c.key}`, filters[c.key] || null);
    const qs = u.toString();
    history.replaceState(history.state, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  }, [q, sort, filters, columns, p]);

  const options = useMemo(() => {
    const o: Record<string, string[]> = {};
    for (const c of columns) if (c.filter) o[c.key] = [...new Set(rows.map((r) => r.values[c.key]).filter((v) => v != null && v !== '').map(String))].sort((a, b) => a.localeCompare(b));
    return o;
  }, [columns, rows]);

  const shown = useMemo(() => {
    const terms = asciiDigits(q.trim().toLowerCase()).split(/\s+/).filter(Boolean);
    const searchable = columns.filter((c) => !c.actions);
    let out = rows.filter((r) => {
      for (const [k, v] of Object.entries(filters)) if (v && String(r.values[k] ?? '') !== v) return false;
      if (!terms.length) return true;
      const hay = asciiDigits(searchable.map((c) => norm(r.values[c.key])).join(' '));
      return terms.every((t) => hay.includes(t));
    });
    if (sort) {
      const k = sort.key;
      const m = sort.dir === 'asc' ? 1 : -1;
      out = [...out].sort((a, b) => {
        const x = a.values[k], y = b.values[k];
        if (x == null || x === '') return 1;
        if (y == null || y === '') return -1;
        if (typeof x === 'number' && typeof y === 'number') return (x - y) * m;
        return String(x).localeCompare(String(y), bn ? 'bn' : 'en', { numeric: true }) * m;
      });
    }
    return out;
  }, [rows, columns, q, filters, sort, bn]);

  useEffect(() => setPage(0), [q, filters, sort, size]);
  const pages = Math.max(1, Math.ceil(shown.length / size));
  const view = shown.slice(page * size, page * size + size);
  const active = Object.values(filters).filter(Boolean).length + (q ? 1 : 0);

  const clickSort = (key: string) =>
    setSort((s) => (!s || s.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));

  const exportCsv = () => {
    const cols = columns.filter((c) => !c.actions);
    const esc = (v: Val) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.map((c) => esc(c.label)).join(','), ...shown.map((r) => cols.map((c) => esc(r.values[c.key])).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${props.exportName ?? 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const label = (key: string, v: string) => props.filterLabels?.[key]?.[v] ?? v;
  const align = (c: GridColumn) => (c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left');

  return (
    <section className="space-y-3" aria-label={props.title}>
      {/* toolbar: title + totals + add */}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <h1 className="text-[26px] leading-tight">{props.title}</h1>
        <span className="mb-1 text-sm tabular-nums" style={{ color: 'var(--muted)' }}>{shown.length === rows.length ? rows.length : `${shown.length} / ${rows.length}`}</span>
        {props.toolbar && <div className="mb-0.5 flex flex-wrap items-center gap-2">{props.toolbar}</div>}
        {props.addForm && (
          <button type="button" className={`ml-auto ${adding ? 'btn-ghost h-[2.35rem]' : 'btn'}`} aria-expanded={adding} onClick={() => setAdding((x) => !x)}>
            <Icon name={adding ? 'x' : 'plus'} size={16} strokeWidth={2} />
            {adding ? T('Close', 'বন্ধ') : (props.addLabel ?? T('Add new', 'নতুন যোগ'))}
          </button>
        )}
      </div>

      {adding && props.addForm && <div className="card" style={{ borderColor: 'color-mix(in oklab, var(--accent) 35%, var(--border))' }}>{props.addForm}</div>}

      {/* search + all filters + export on ONE row (scrolls sideways on small screens) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-sm" role="search">
        <div className="relative shrink-0">
          <span aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--faint)' }}><Icon name="search" size={16} /></span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={T('Search…', 'খুঁজুন…')}
            aria-label={T('Search', 'খুঁজুন')}
            className="input w-56 py-1.5 pl-8"
          />
        </div>
        {columns.some((c) => c.filter) && <span aria-hidden="true" className="shrink-0" style={{ color: 'var(--faint)' }}><Icon name="filter" size={15} /></span>}
        {columns.filter((c) => c.filter).map((c) => (
          <select
            key={c.key}
            className="input w-auto max-w-[12rem] shrink-0 py-1.5"
            aria-label={c.label}
            value={filters[c.key] ?? ''}
            onChange={(e) => setFilters((f) => ({ ...f, [c.key]: e.target.value }))}
            style={filters[c.key] ? { borderColor: 'var(--accent)', color: 'var(--accent-ink)' } : undefined}
          >
            <option value="">{c.label}: {T('all', 'সব')}</option>
            {options[c.key]!.map((v) => <option key={v} value={v}>{label(c.key, v)}</option>)}
          </select>
        ))}
        {active > 0 && (
          <button type="button" className="shrink-0 whitespace-nowrap text-xs underline" style={{ color: 'var(--accent-ink)' }} onClick={() => { setQ(''); setFilters({}); }}>
            {T('Clear', 'মুছুন')} ({active})
          </button>
        )}
        <span className="ml-auto" />
        <button type="button" className="btn-ghost shrink-0 py-1 text-xs" onClick={exportCsv} disabled={!shown.length}><Icon name="download" size={14} /> CSV</button>
      </div>

      {props.children}

      <div className="overflow-x-auto" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)' }}>
        <table className="w-full text-sm">
          <thead className="text-left" style={{ background: 'var(--surface-2)' }}>
            <tr>
              {columns.map((c) => {
                const can = c.sortable !== false && !c.actions;
                const on = sort?.key === c.key;
                return (
                  <th key={c.key} scope="col" className={`whitespace-nowrap px-4 py-2.5 ${align(c)} ${c.hideSm ? 'hidden md:table-cell' : ''}`} style={{ borderBottom: '1px solid var(--border)' }} aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {can ? (
                      <button type="button" className={`inline-flex items-center gap-1 ${c.align === 'right' ? 'flex-row-reverse' : ''}`} style={on ? { color: 'var(--text)' } : undefined} onClick={() => clickSort(c.key)}>
                        {c.label}
                        <span aria-hidden="true" className="text-[10px]" style={{ color: on ? 'var(--accent)' : 'var(--border-strong)' }}>{on ? (sort!.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {view.map((r) => (
              <tr key={r.id} className={`hover:bg-[var(--surface-2)] ${r.muted ? 'opacity-55' : ''}`}>
                {columns.map((c, i) => {
                  const content = r.cells?.[c.key] ?? (r.values[c.key] ?? '-');
                  return (
                    <td key={c.key} className={`px-4 py-2.5 align-middle ${align(c)} ${c.hideSm ? 'hidden md:table-cell' : ''}`} style={{ borderTop: '1px solid var(--border)' }}>
                      {i === 0 && r.href ? <Link href={r.href} className="font-semibold no-underline hover:underline" style={{ color: 'var(--accent-ink)' }}>{content}</Link> : content}
                    </td>
                  );
                })}
              </tr>
            ))}
            {!view.length && (
              <tr>
                <td colSpan={columns.length} className="px-4 py-14 text-center" style={{ color: 'var(--muted)' }}>
                  <span className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full" style={{ background: 'var(--surface-3)', color: 'var(--faint)' }}><Icon name={rows.length ? 'search' : 'list'} /></span>
                  {rows.length ? T('No match. Change the search or filters.', 'কিছু মেলেনি। খোঁজা বা ফিল্টার বদলান।') : (props.empty ?? T('Nothing here yet.', 'এখনো কিছু নেই।'))}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {shown.length > 10 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-1">
            {T('Rows', 'সারি')}
            <select className="input w-auto py-1" value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {[10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <span className="ml-auto text-slate-500">{page * size + 1}-{Math.min(shown.length, (page + 1) * size)} / {shown.length}</span>
          <button type="button" className="btn-ghost py-1" disabled={page === 0} onClick={() => setPage(0)} aria-label={T('First page', 'প্রথম পাতা')}>«</button>
          <button type="button" className="btn-ghost py-1" disabled={page === 0} onClick={() => setPage((x) => x - 1)} aria-label={T('Previous', 'আগের')}>‹</button>
          <span>{page + 1} / {pages}</span>
          <button type="button" className="btn-ghost py-1" disabled={page >= pages - 1} onClick={() => setPage((x) => x + 1)} aria-label={T('Next', 'পরের')}>›</button>
          <button type="button" className="btn-ghost py-1" disabled={page >= pages - 1} onClick={() => setPage(pages - 1)} aria-label={T('Last page', 'শেষ পাতা')}>»</button>
        </div>
      )}
    </section>
  );
}
