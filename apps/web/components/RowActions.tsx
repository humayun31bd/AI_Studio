'use client';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';

type Action = (fd: FormData) => Promise<void>;

export interface RowAction {
  label: string;
  icon?: string;
  /** navigate */
  href?: string;
  /** run a server action with these hidden fields (one click) */
  action?: Action;
  fields?: Record<string, string>;
  /** ask before running (destructive) */
  confirm?: string;
  /** open a dialog with this content (edit forms, reason forms) */
  dialog?: ReactNode;
  dialogTitle?: string;
  danger?: boolean;
  disabled?: boolean;
  /** shown greyed with this hint when disabled */
  hint?: string;
}

/**
 * "Actions" button for a grid row: opens a menu (positioned with `fixed`, so table scrolling does not clip it).
 * Items navigate, run a server action (with optional confirm), or open a modal dialog holding a server form.
 * Keyboard: Enter/Space opens, arrows move, Esc closes.
 */
export function RowActions({ items, bn, label }: { items: (RowAction | false | null | undefined)[]; bn: boolean; label?: string }) {
  const list = items.filter(Boolean) as RowAction[];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const [dlg, setDlg] = useState<RowAction | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const T = (en: string, b: string) => (bn ? b : en);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = 44 * list.length + 12;
    const up = r.bottom + h > innerHeight && r.top > h;
    setPos({ top: up ? r.top - 4 : r.bottom + 4, left: Math.max(8, r.right - 208), up });
  }, [open, list.length]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const els = [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not([aria-disabled=true])') ?? [])];
        const i = els.indexOf(document.activeElement as HTMLElement);
        els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
      }
    };
    const close = () => setOpen(false);
    addEventListener('mousedown', away);
    addEventListener('keydown', key);
    addEventListener('scroll', close, true);
    addEventListener('resize', close);
    setTimeout(() => menu.current?.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled=true])')?.focus(), 0);
    return () => {
      removeEventListener('mousedown', away);
      removeEventListener('keydown', key);
      removeEventListener('scroll', close, true);
      removeEventListener('resize', close);
    };
  }, [open]);

  useEffect(() => {
    if (dlg && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [dlg]);

  if (!list.length) return null;
  const itemCls = (a: RowAction) =>
    `flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13px] no-underline outline-none focus:bg-[var(--surface-3)] hover:bg-[var(--surface-3)] ${a.disabled ? 'cursor-not-allowed opacity-45' : ''} ${a.danger ? 'text-red-700 dark:text-red-400' : ''}`;
  const inner = (a: RowAction) => (
    <>
      <span className="shrink-0" style={{ color: a.danger ? undefined : 'var(--muted)' }}><Icon name={(a.icon ?? 'chevronR') as IconName} size={15} /></span>
      <span className="flex-1">{a.label}</span>
    </>
  );

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="btn-ghost inline-flex items-center gap-1 py-1 text-xs"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
      >
        {label ?? T('Actions', 'অ্যাকশন')}
        <Icon name="chevronR" size={12} strokeWidth={2} className={open ? '-rotate-90' : 'rotate-90'} />
      </button>

      {open && pos && typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            className="fixed z-[60] w-52 rounded-xl p-1.5"
            style={{ top: pos.up ? undefined : pos.top, bottom: pos.up ? innerHeight - pos.top : undefined, left: pos.left, background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-lg)' }}
          >
            {list.map((a, i) => {
              const key = `${a.label}-${i}`;
              const title = a.disabled ? a.hint : undefined;
              if (a.disabled) return <div key={key} role="menuitem" aria-disabled="true" title={title} className={itemCls(a)}>{inner(a)}</div>;
              if (a.href) return <Link key={key} role="menuitem" href={a.href} className={itemCls(a)} style={{ color: a.danger ? undefined : 'var(--text)' }} onClick={() => setOpen(false)}>{inner(a)}</Link>;
              if (a.dialog)
                return (
                  <button key={key} role="menuitem" type="button" className={itemCls(a)} onClick={() => { setOpen(false); setDlg(a); }}>
                    {inner(a)}
                  </button>
                );
              return (
                <form
                  key={key}
                  action={a.action}
                  onSubmit={(e) => {
                    if (a.confirm && !confirm(a.confirm)) e.preventDefault();
                    else setOpen(false);
                  }}
                >
                  {Object.entries(a.fields ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                  <button role="menuitem" className={itemCls(a)}>{inner(a)}</button>
                </form>
              );
            })}
          </div>,
          document.body,
        )}

      {dlg && (
        <dialog
          ref={dialog}
          onClose={() => setDlg(null)}
          onClick={(e) => e.target === dialog.current && dialog.current?.close()}
          className="w-[min(94vw,760px)] rounded-2xl p-0 backdrop:bg-black/40"
          style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-lg)' }}
        >
          <div className="flex items-center gap-2 border-b px-5 py-3" style={{ borderColor: 'var(--border)' }}>
            <h2 className="flex-1 font-semibold">{dlg.dialogTitle ?? dlg.label}</h2>
            <button type="button" className="rounded-md p-1.5" style={{ color: 'var(--muted)' }} aria-label={T('Close', 'বন্ধ')} onClick={() => dialog.current?.close()}>
              <Icon name="x" />
            </button>
          </div>
          {/* closing on submit: the server action redirects back with a success / error banner */}
          <div className="max-h-[75vh] overflow-y-auto p-5 text-left" onSubmitCapture={() => setTimeout(() => dialog.current?.close(), 50)}>
            {dlg.dialog}
          </div>
        </dialog>
      )}
    </>
  );
}
