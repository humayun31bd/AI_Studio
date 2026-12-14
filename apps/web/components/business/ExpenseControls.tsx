import type { ReactNode } from 'react';
import { EXPENSE_CATEGORIES, PAY_METHODS, ymd } from '@/app/[locale]/business/guard';
import { receiptsOf } from '@/lib/expenses';
import { RowActions, type RowAction } from '@/components/RowActions';

type Exp = {
  id: string; date: Date; category: string; description: string; amount: unknown; method: string | null; ref: string | null;
  status: string; employeeId: string | null; orderId: string | null; receipts: unknown; note: string | null;
};
type Action = (fd: FormData) => Promise<void>;

const fileHref = (key: string) => `/api/v1/files/${key.split('/').map(encodeURIComponent).join('/')}`;

/** Paper-clip links to an expense's receipts (+ remove buttons when editable). */
export function Receipts({ e, remove, bn }: { e: Exp; remove?: Action; bn: boolean }) {
  const list = receiptsOf(e.receipts);
  if (!list.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {list.map((r, i) => (
        <span key={r.key} className="inline-flex items-center gap-0.5">
          <a href={fileHref(r.key)} className="badge no-underline" title={r.name} aria-label={`${bn ? 'রসিদ' : 'Receipt'} ${i + 1}: ${r.name}`}>📎{list.length > 1 ? i + 1 : ''}</a>
          {remove && e.status !== 'paid' && (
            <form action={remove}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="key" value={r.key} /><button className="text-[10px] text-red-600" aria-label={bn ? 'রসিদ সরান' : 'Remove receipt'}>✕</button></form>
          )}
        </span>
      ))}
    </span>
  );
}

/** Inline edit form inside a <details>; locked once paid. */
export function EditExpense({ e, action, bn, staff, orders, ownClaim }: {
  e: Exp; action: Action; bn: boolean; staff?: { id: string; name: string }[]; orders?: { id: string; no: string; title: string }[]; ownClaim?: boolean;
}) {
  if (e.status === 'paid') return null;
  const T = (en: string, b: string) => (bn ? b : en);
  return (
    <details className="relative">
      <summary className="btn-ghost cursor-pointer list-none py-1 text-xs">{T('Edit', 'সম্পাদনা')}</summary>
      <div className="card absolute right-0 z-20 mt-1 w-[min(92vw,420px)] text-left shadow-lg"><ExpenseForm e={e} action={action} bn={bn} staff={staff} orders={orders} ownClaim={ownClaim} /></div>
    </details>
  );
}

export function ExpenseForm({ e, action, bn, staff, orders, ownClaim }: {
  e: Exp; action: Action; bn: boolean; staff?: { id: string; name: string }[]; orders?: { id: string; no: string; title: string }[]; ownClaim?: boolean;
}) {
  const T = (en: string, b: string) => (bn ? b : en);
  const cats = ownClaim ? EXPENSE_CATEGORIES.filter(([k]) => !['salary', 'bonus', 'commission', 'rent'].includes(k)) : EXPENSE_CATEGORIES;
  return (
      <form action={action} className="grid gap-2 text-left">
        <input type="hidden" name="id" value={e.id} />
        <div className="grid grid-cols-2 gap-2">
          <input className="input" type="date" name="date" defaultValue={ymd(e.date)} aria-label={T('Date', 'তারিখ')} />
          <input className="input" name="amount" type="number" step="0.01" min="0.01" defaultValue={String(e.amount)} aria-label={T('Amount', 'টাকা')} required />
        </div>
        <select className="input" name="category" defaultValue={e.category} aria-label={T('Category', 'ক্যাটাগরি')}>{cats.map(([k, en, b]) => <option key={k} value={k}>{bn ? b : en}</option>)}</select>
        <input className="input" name="description" defaultValue={e.description} aria-label={T('Description', 'বিবরণ')} required />
        <div className="grid grid-cols-2 gap-2">
          <select className="input" name="method" defaultValue={e.method ?? ''} aria-label={T('Method', 'মাধ্যম')}><option value="">-</option>{PAY_METHODS.map((x) => <option key={x}>{x}</option>)}</select>
          <input className="input" name="ref" defaultValue={e.ref ?? ''} placeholder={T('Ref / voucher', 'রেফ / ভাউচার')} />
        </div>
        {staff && (
          <select className="input" name="employeeId" defaultValue={e.employeeId ?? ''} aria-label={T('Employee', 'কর্মী')}><option value="">{T('No employee', 'কর্মী নেই')}</option>{staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        )}
        {orders && (
          <select className="input" name="orderId" defaultValue={e.orderId ?? ''} aria-label={T('Order', 'অর্ডার')}><option value="">{T('No order', 'অর্ডার নেই')}</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.no} · {o.title}</option>)}</select>
        )}
        <label className="text-xs">{T('Add receipts (image/PDF)', 'রসিদ যোগ করুন (ছবি/PDF)')}<input className="input" type="file" name="receipts" accept="image/*,application/pdf" multiple /></label>
        <button className="btn">{T('Save', 'সংরক্ষণ')}</button>
      </form>
  );
}

/** All per-expense actions in one "Actions" menu (edit / approve / reject / pay / re-open / delete). */
export function ExpenseRowActions({ e, edit, review, del, bn, staff, orders }: {
  e: Exp; edit: Action; review: Action; del: Action; bn: boolean; staff?: { id: string; name: string }[]; orders?: { id: string; no: string; title: string }[];
}) {
  const T = (en: string, b: string) => (bn ? b : en);
  const move = (to: string, label: string, icon: string, confirm?: string): RowAction => ({ label, icon, action: review, fields: { id: e.id, status: to }, confirm });
  return (
    <RowActions
      bn={bn}
      items={[
        e.status !== 'paid' && { label: T('Edit', 'এডিট'), icon: 'edit', dialogTitle: T('Edit expense', 'খরচ এডিট'), dialog: <ExpenseForm e={e} action={edit} bn={bn} staff={staff} orders={orders} /> },
        e.status === 'pending' && move('approved', T('Approve', 'অনুমোদন'), 'ok'),
        e.status === 'pending' && {
          label: T('Reject', 'বাতিল'), icon: 'ban', dialogTitle: T('Reject expense', 'খরচ বাতিল'),
          dialog: (
            <form action={review} className="flex flex-wrap gap-2">
              <input type="hidden" name="id" value={e.id} /><input type="hidden" name="status" value="rejected" />
              <input className="input flex-1" name="note" placeholder={T('Reason (required)', 'কারণ (আবশ্যক)')} required aria-label={T('Reason for rejecting', 'বাতিলের কারণ')} />
              <button className="btn">{T('Reject', 'বাতিল')}</button>
            </form>
          ),
        },
        e.status === 'approved' && move('paid', T('Mark paid', 'পরিশোধিত'), 'payslip'),
        e.status === 'paid' && move('approved', T('Re-open', 'আবার খুলুন'), 'undo', T('Re-open this paid expense?', 'এই পরিশোধিত খরচ আবার খুলবেন?')),
        e.status === 'rejected' && move('pending', T('Re-open', 'আবার খুলুন'), 'undo'),
        e.status !== 'paid'
          ? { label: T('Delete', 'মুছুন'), icon: 'trash', danger: true, action: del, fields: { id: e.id }, confirm: T(`Delete "${e.description}"?`, `"${e.description}" মুছবেন?`) }
          : { label: T('Delete', 'মুছুন'), icon: 'lock', disabled: true, hint: T('Paid expenses are locked. Re-open first.', 'পরিশোধিত খরচ লক। আগে আবার খুলুন।') },
      ]}
    />
  );
}

/** Approve / reject (with reason) / mark paid / re-open / delete, depending on status. */
export function ReviewButtons({ e, review, del, bn }: { e: Exp; review: Action; del: Action; bn: boolean }) {
  const T = (en: string, b: string) => (bn ? b : en);
  const move = (to: string, label: string, cls = 'btn-ghost py-1 text-xs') => (
    <form action={review}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="status" value={to} /><button className={cls}>{label}</button></form>
  );
  const reject = (
    <details className="relative">
      <summary className="btn-ghost cursor-pointer list-none py-1 text-xs">{T('Reject', 'বাতিল')}</summary>
      <form action={review} className="card absolute right-0 z-20 mt-1 flex w-72 gap-2 shadow-lg">
        <input type="hidden" name="id" value={e.id} /><input type="hidden" name="status" value="rejected" />
        <input className="input flex-1" name="note" placeholder={T('Reason', 'কারণ')} required aria-label={T('Reason for rejecting', 'বাতিলের কারণ')} />
        <button className="btn py-1 text-xs">{T('Reject', 'বাতিল')}</button>
      </form>
    </details>
  );
  const parts: ReactNode[] = [];
  if (e.status === 'pending') parts.push(<span key="a">{move('approved', T('Approve', 'অনুমোদন'))}</span>, <span key="r">{reject}</span>);
  if (e.status === 'approved') parts.push(<span key="p">{move('paid', T('Mark paid', 'পরিশোধিত'))}</span>);
  if (e.status === 'paid') parts.push(<span key="o">{move('approved', T('Re-open', 'আবার খুলুন'), 'px-1 text-xs underline')}</span>);
  if (e.status === 'rejected') parts.push(<span key="o">{move('pending', T('Re-open', 'আবার খুলুন'), 'px-1 text-xs underline')}</span>);
  if (e.status !== 'paid')
    parts.push(<form key="d" action={del}><input type="hidden" name="id" value={e.id} /><button className="px-1 text-xs text-red-600 hover:underline" aria-label={T('Delete', 'মুছুন')} title={T('Delete', 'মুছুন')}>✕</button></form>);
  return <div className="flex flex-wrap items-center gap-1">{parts}</div>;
}
