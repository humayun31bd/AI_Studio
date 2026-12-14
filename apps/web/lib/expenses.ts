import { prisma } from '@ams/db';
import { notify } from './notify';
import { saveUpload, MAX_UPLOAD_BYTES, type StoredFile } from './storage';

/**
 * Expenses core: one place for the rules so the business pages, staff self-service and e2e share them.
 * Status flow: pending -> approved | rejected; approved -> paid | pending; rejected -> pending (re-open).
 * Paid entries are locked (no edit/delete) so the books cannot change silently; re-open them first.
 */
type By = { id: string; orgId: string; roles?: readonly string[]; ip?: string | null };
export type ExpenseStatus = 'pending' | 'approved' | 'rejected' | 'paid';

const NEXT: Record<ExpenseStatus, ExpenseStatus[]> = {
  pending: ['approved', 'rejected'],
  approved: ['paid', 'pending', 'rejected'],
  rejected: ['pending'],
  paid: ['approved'],
};
export const canMove = (from: string, to: string) => (NEXT[from as ExpenseStatus] ?? []).includes(to as ExpenseStatus);

export const MAX_RECEIPTS = 5;
const RECEIPT_TYPES = /^(image\/|application\/pdf$)/;
export const receiptsOf = (v: unknown): StoredFile[] => (Array.isArray(v) ? v : []).filter((r): r is StoredFile => !!r && typeof r === 'object' && (r as { kind?: string }).kind === 'file');

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const audit = (by: By, entityId: string, action: string, after?: object) =>
  prisma.auditLog.create({ data: { orgId: by.orgId, actorId: by.id, entity: 'expense', entityId, action, after, ip: by.ip ?? null } });

async function storeReceipts(orgId: string, files: File[]) {
  const real = files.filter((f) => f && f.size > 0);
  if (real.length > MAX_RECEIPTS) throw new Error(`Max ${MAX_RECEIPTS} receipts`);
  for (const f of real) {
    if (f.size > MAX_UPLOAD_BYTES) throw new Error('Receipt file too large');
    if (!RECEIPT_TYPES.test(f.type || '')) throw new Error('Receipts must be images or PDF');
  }
  const out: StoredFile[] = [];
  for (const f of real) out.push(await saveUpload(orgId, f));
  return out;
}

export interface ExpenseInput {
  date?: Date | null;
  category: string;
  description: string;
  amount: number;
  method?: string | null;
  ref?: string | null;
  employeeId?: string | null;
  orderId?: string | null;
}

function check(p: ExpenseInput) {
  if (!Number.isFinite(p.amount) || p.amount <= 0) throw new Error('Amount must be more than 0');
  if (p.amount > 100_000_000) throw new Error('Amount is too large');
  if (!p.description.trim()) throw new Error('Description is required');
  if (p.date && p.date.getTime() > Date.now() + 7 * 86_400_000) throw new Error('Date is too far in the future');
}

async function checkLinks(orgId: string, p: ExpenseInput) {
  if (p.employeeId && !(await prisma.user.findFirst({ where: { id: p.employeeId, orgId, clientId: null } }))) throw new Error('Employee not found');
  if (p.orderId && !(await prisma.salesOrder.findFirst({ where: { id: p.orderId, orgId } }))) throw new Error('Order not found');
}

/** Finance/admin users who review claims. */
async function reviewers(orgId: string) {
  const rs = await prisma.userRole.findMany({ where: { orgId, role: { rbac: { in: ['admin', 'finance'] } } }, select: { userId: true } });
  return [...new Set(rs.map((r) => r.userId))];
}

/** Business side: add an expense with any status (default paid). */
export async function addExpense(by: By, p: ExpenseInput, status: ExpenseStatus = 'paid', files: File[] = []) {
  check(p);
  await checkLinks(by.orgId, p);
  const receipts = await storeReceipts(by.orgId, files);
  const e = await prisma.expense.create({
    data: {
      orgId: by.orgId, date: p.date ?? new Date(), category: p.category || 'other', description: p.description.trim(), amount: money(p.amount),
      method: p.method || null, ref: p.ref || null, employeeId: p.employeeId || null, orderId: p.orderId || null,
      status, reviewedBy: status === 'pending' ? null : by.id, paidAt: status === 'paid' ? new Date() : null, receipts: receipts as object[], createdBy: by.id,
    },
  });
  await audit(by, e.id, 'create', { amount: p.amount, category: e.category, status, receipts: receipts.length });
  return e;
}

/** Staff self-service claim: always pending, always for the claimant. Reviewers get an in-app notice. */
export async function claimExpense(by: By, p: Omit<ExpenseInput, 'employeeId'>, files: File[] = []) {
  check(p);
  await checkLinks(by.orgId, p);
  const receipts = await storeReceipts(by.orgId, files);
  const e = await prisma.expense.create({
    data: {
      orgId: by.orgId, date: p.date ?? new Date(), category: p.category || 'other', description: p.description.trim(), amount: money(p.amount),
      method: p.method || null, ref: p.ref || null, employeeId: by.id, orderId: p.orderId || null, status: 'pending', receipts: receipts as object[], createdBy: by.id,
    },
  });
  await audit(by, e.id, 'claim', { amount: p.amount, receipts: receipts.length });
  const me = await prisma.user.findUnique({ where: { id: by.id }, select: { name: true } });
  for (const uid of await reviewers(by.orgId)) {
    if (uid === by.id) continue;
    await notify(prisma, { orgId: by.orgId, userId: uid, kind: 'expense.claim', bn: `নতুন খরচের দাবি: ${me?.name ?? ''} ৳${p.amount}`, en: `New expense claim: ${me?.name ?? ''} ৳${p.amount}`, link: '/business/expenses?status=pending' });
  }
  return e;
}

/** Move status. Rejecting needs a reason; the employee is told about every decision on their claim. */
export async function reviewExpense(by: By, id: string, to: ExpenseStatus, note?: string | null) {
  const e = await prisma.expense.findFirst({ where: { id, orgId: by.orgId } });
  if (!e) throw new Error('Expense not found');
  if (!canMove(e.status, to)) throw new Error(`Cannot change ${e.status} to ${to}`);
  if (to === 'rejected' && !note?.trim()) throw new Error('Give a reason when rejecting');
  if (e.employeeId === by.id && e.status === 'pending' && to !== 'pending' && !by.roles?.includes('admin')) throw new Error('You cannot approve your own claim');
  await prisma.expense.update({
    where: { id },
    data: { status: to, reviewedBy: by.id, note: note?.trim() || (to === 'rejected' ? e.note : null), paidAt: to === 'paid' ? new Date() : to === 'approved' && e.status === 'paid' ? null : e.paidAt },
  });
  await audit(by, id, to, { from: e.status, note: note?.trim() || undefined });
  if (e.employeeId && e.employeeId !== by.id && e.createdBy === e.employeeId) {
    const label = { approved: ['অনুমোদিত', 'approved'], rejected: ['বাতিল', 'rejected'], paid: ['পরিশোধিত', 'paid'], pending: ['আবার খোলা হয়েছে', 're-opened'] }[to];
    await notify(prisma, {
      orgId: by.orgId, userId: e.employeeId, kind: `expense.${to}`,
      bn: `আপনার দাবি ${label[0]}: ${e.description} ৳${Number(e.amount)}${to === 'rejected' ? ` (${note})` : ''}`,
      en: `Your claim was ${label[1]}: ${e.description} ৳${Number(e.amount)}${to === 'rejected' ? ` (${note})` : ''}`,
      link: '/studio/expenses',
    });
  }
}

/** Edit while not paid. Claimants can edit their own pending claim only. */
export async function updateExpense(by: By, id: string, p: ExpenseInput, files: File[] = [], asOwner = false) {
  const e = await prisma.expense.findFirst({ where: { id, orgId: by.orgId } });
  if (!e) throw new Error('Expense not found');
  if (e.status === 'paid') throw new Error('Paid expenses are locked. Re-open it first.');
  if (asOwner && (e.employeeId !== by.id || e.status !== 'pending')) throw new Error('You can only edit your own pending claim');
  check(p);
  await checkLinks(by.orgId, p);
  const added = await storeReceipts(by.orgId, files);
  const receipts = [...receiptsOf(e.receipts), ...added];
  if (receipts.length > MAX_RECEIPTS) throw new Error(`Max ${MAX_RECEIPTS} receipts`);
  const data = {
    date: p.date ?? e.date, category: p.category || e.category, description: p.description.trim(), amount: money(p.amount), method: p.method || null, ref: p.ref || null,
    ...(asOwner ? {} : { employeeId: p.employeeId || null }), orderId: p.orderId || null, receipts: receipts as object[],
  };
  await prisma.expense.update({ where: { id }, data });
  await audit(by, id, 'update', { before: { amount: Number(e.amount), category: e.category, description: e.description }, after: { amount: p.amount, category: data.category, description: data.description }, receiptsAdded: added.length });
}

export async function removeReceipt(by: By, id: string, key: string, asOwner = false) {
  const e = await prisma.expense.findFirst({ where: { id, orgId: by.orgId } });
  if (!e) throw new Error('Expense not found');
  if (e.status === 'paid') throw new Error('Paid expenses are locked');
  if (asOwner && (e.employeeId !== by.id || e.status !== 'pending')) throw new Error('Not allowed');
  const list = receiptsOf(e.receipts);
  if (!list.some((r) => r.key === key)) throw new Error('Receipt not found');
  await prisma.expense.update({ where: { id }, data: { receipts: list.filter((r) => r.key !== key) as object[] } });
  await audit(by, id, 'receipt_remove', { key });
}

/** Delete: never paid ones. Claimants may withdraw their own pending claim. */
export async function deleteExpense(by: By, id: string, asOwner = false) {
  const e = await prisma.expense.findFirst({ where: { id, orgId: by.orgId } });
  if (!e) throw new Error('Expense not found');
  if (e.status === 'paid') throw new Error('Paid expenses cannot be deleted. Re-open it first.');
  if (asOwner && (e.employeeId !== by.id || e.status !== 'pending')) throw new Error('You can only withdraw your own pending claim');
  await prisma.expense.delete({ where: { id } });
  await audit(by, id, asOwner ? 'withdraw' : 'delete', { amount: Number(e.amount), category: e.category, description: e.description, status: e.status });
}

/** Pay every approved expense of one employee at once (e.g. reimburse all claims with the salary). */
export async function payAllApproved(by: By, employeeId: string, method?: string | null) {
  const list = await prisma.expense.findMany({ where: { orgId: by.orgId, employeeId, status: 'approved' } });
  if (!list.length) return { count: 0, total: 0 };
  await prisma.expense.updateMany({ where: { id: { in: list.map((x) => x.id) } }, data: { status: 'paid', paidAt: new Date(), reviewedBy: by.id, ...(method ? { method } : {}) } });
  const total = list.reduce((t, x) => t + Number(x.amount), 0);
  await audit(by, employeeId, 'pay_all', { count: list.length, total });
  await notify(prisma, { orgId: by.orgId, userId: employeeId, kind: 'expense.paid', bn: `${list.length}টি খরচ পরিশোধ হয়েছে: ৳${total}`, en: `${list.length} expenses paid out: ৳${total}`, link: '/studio/expenses' });
  return { count: list.length, total };
}

/* ---------------- payslip ---------------- */
export const PAY_CATS = ['salary', 'bonus', 'commission', 'freelancer'];

/** Month statement for one employee: earnings (salary/bonus/commission/freelancer) + reimbursed claims. Rejected/pending excluded. */
export async function payslip(orgId: string, employeeId: string, month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Pick a month');
  const [y, m] = month.split('-').map(Number) as [number, number];
  const from = new Date(Date.UTC(y, m - 1, 1)), to = new Date(Date.UTC(y, m, 0));
  const u = await prisma.user.findFirst({ where: { id: employeeId, orgId, clientId: null } });
  if (!u) throw new Error('Employee not found');
  const rows = await prisma.expense.findMany({ where: { orgId, employeeId, status: { in: ['approved', 'paid'] }, date: { gte: from, lte: to } }, orderBy: { date: 'asc' } });
  const earnings = rows.filter((r) => PAY_CATS.includes(r.category));
  const reimb = rows.filter((r) => !PAY_CATS.includes(r.category));
  const sum = (xs: typeof rows) => xs.reduce((t, r) => t + Number(r.amount), 0);
  const unpaid = sum(rows.filter((r) => r.status === 'approved'));
  return { user: u, month, earnings, reimb, earningsTotal: sum(earnings), reimbTotal: sum(reimb), total: sum(rows), paid: sum(rows) - unpaid, unpaid };
}
