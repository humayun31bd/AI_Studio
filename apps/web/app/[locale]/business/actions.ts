'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { prisma } from '@ams/db';
import { getActor } from '@/lib/session';
import * as ex from '@/lib/expenses';
import { orBack } from '@/lib/action';
import { requireBiz } from './guard';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const num = (fd: FormData, k: string) => Number(s(fd, k) || 0);
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const day = (v: string) => (v ? new Date(v + 'T00:00:00Z') : new Date());
const audit = (orgId: string, actorId: string, entity: string, entityId: string, action: string, after?: object) =>
  prisma.auditLog.create({ data: { orgId, actorId, entity, entityId, action, after } });
const refresh = () => revalidatePath('/[locale]/business', 'layout');

/* ---------------- services ---------------- */
export async function saveService(fd: FormData) {
  const a = await requireBiz();
  const data = {
    nameEn: s(fd, 'nameEn'), nameBn: s(fd, 'nameBn') || s(fd, 'nameEn'), code: s(fd, 'code') || null,
    category: s(fd, 'category') || 'other', unit: s(fd, 'unit') || 'item',
    price: money(num(fd, 'price')), costEstimate: money(num(fd, 'costEstimate')), vatPct: money(num(fd, 'vatPct')),
    active: fd.get('active') !== null,
  };
  const id = s(fd, 'id');
  await orBack(async () => {
    if (!data.nameEn) throw new Error('Name is required');
    if (id) await prisma.service.updateMany({ where: { id, orgId: a.orgId }, data });
    else await prisma.service.create({ data: { ...data, orgId: a.orgId } });
  }, id ? { en: 'Service saved.', bn: 'সার্ভিস সেভ হয়েছে।' } : { en: 'Service added.', bn: 'সার্ভিস যোগ হয়েছে।' });
  refresh();
}

export async function toggleService(fd: FormData) {
  const a = await requireBiz();
  await orBack(async () => {
    const v = await prisma.service.findFirst({ where: { id: s(fd, 'id'), orgId: a.orgId } });
    if (!v) throw new Error('Service not found');
    await prisma.service.update({ where: { id: v.id }, data: { active: !v.active } });
  }, { en: 'Service status updated.', bn: 'সার্ভিসের অবস্থা হালনাগাদ হয়েছে।' });
  refresh();
}

/** Hard delete only when no order line uses it (old orders keep their description anyway, but we keep the link honest). */
export async function deleteService(fd: FormData) {
  const a = await requireBiz();
  await orBack(async () => {
    const v = await prisma.service.findFirst({ where: { id: s(fd, 'id'), orgId: a.orgId } });
    if (!v) throw new Error('Service not found');
    const used = await prisma.salesOrderLine.count({ where: { orgId: a.orgId, serviceId: v.id } });
    if (used) throw new Error(`Used on ${used} order line(s). Deactivate it instead.`);
    await prisma.service.delete({ where: { id: v.id } });
    await audit(a.orgId, a.id, 'service', v.id, 'delete', { name: v.nameEn });
  }, { en: 'Service deleted.', bn: 'সার্ভিস মুছে ফেলা হয়েছে।' });
  refresh();
}

/* ---------------- orders ---------------- */
async function nextOrderNo(orgId: string) {
  const y = new Date().getFullYear();
  const n = await prisma.salesOrder.count({ where: { orgId, no: { startsWith: `SO-${y}-` } } });
  return `SO-${y}-${String(n + 1).padStart(4, '0')}`;
}

async function recalc(orderId: string) {
  const o = await prisma.salesOrder.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true, payments: true } });
  const subtotal = o.lines.reduce((t, l) => t + Number(l.net), 0);
  const vat = o.lines.reduce((t, l) => t + Number(l.vat), 0);
  const total = subtotal + vat - Number(o.discount);
  const paid = o.payments.reduce((t, p) => t + Number(p.amount), 0);
  await prisma.salesOrder.update({ where: { id: orderId }, data: { subtotal: money(subtotal), vat: money(vat), total: money(total), paid: money(paid) } });
}

export async function createOrder(fd: FormData) {
  const a = await requireBiz();
  const clientId = z.string().uuid().parse(s(fd, 'clientId'));
  await prisma.client.findFirstOrThrow({ where: { id: clientId, orgId: a.orgId } });
  const services = await prisma.service.findMany({ where: { orgId: a.orgId } });
  const lines: { serviceId: string | null; description: string; qty: number; unitPrice: number; vatPct: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const sid = s(fd, `line${i}.serviceId`), desc = s(fd, `line${i}.description`), qty = num(fd, `line${i}.qty`);
    if (!sid && !desc) continue;
    const svc = services.find((x) => x.id === sid);
    const price = s(fd, `line${i}.unitPrice`) ? num(fd, `line${i}.unitPrice`) : Number(svc?.price ?? 0);
    lines.push({ serviceId: svc?.id ?? null, description: desc || (svc ? svc.nameEn : 'Item'), qty: qty || 1, unitPrice: price, vatPct: Number(svc?.vatPct ?? 15) });
  }
  if (!lines.length) throw new Error('Add at least one service line');
  const o = await prisma.salesOrder.create({
    data: {
      orgId: a.orgId, no: await nextOrderNo(a.orgId), clientId, title: s(fd, 'title') || lines[0]!.description,
      status: s(fd, 'status') || 'confirmed', orderDate: day(s(fd, 'orderDate')), dueDate: s(fd, 'dueDate') ? day(s(fd, 'dueDate')) : null,
      discount: money(num(fd, 'discount')), notes: s(fd, 'notes') || null, createdBy: a.id,
      lines: {
        create: lines.map((l) => {
          const net = l.qty * l.unitPrice, vat = (net * l.vatPct) / 100;
          return { orgId: a.orgId, serviceId: l.serviceId, description: l.description, qty: money(l.qty), unitPrice: money(l.unitPrice), vatPct: money(l.vatPct), net: money(net), vat: money(vat), total: money(net + vat) };
        }),
      },
    },
  });
  await recalc(o.id);
  await audit(a.orgId, a.id, 'sales_order', o.id, 'create', { no: o.no });
  redirect(`/${s(fd, 'locale') || 'bn'}/business/orders/${o.id}`);
}

export async function setOrderStatus(fd: FormData) {
  const a = await requireBiz();
  const id = s(fd, 'id'), status = s(fd, 'status');
  await prisma.salesOrder.updateMany({ where: { id, orgId: a.orgId }, data: { status } });
  await audit(a.orgId, a.id, 'sales_order', id, 'status', { status });
  refresh();
}

export async function addPayment(fd: FormData) {
  const a = await requireBiz();
  const orderId = s(fd, 'orderId');
  await prisma.salesOrder.findFirstOrThrow({ where: { id: orderId, orgId: a.orgId } });
  const amount = num(fd, 'amount');
  if (amount <= 0) throw new Error('Amount must be positive');
  const p = await prisma.orderPayment.create({ data: { orgId: a.orgId, orderId, amount: money(amount), method: s(fd, 'method') || 'bank', ref: s(fd, 'ref') || null, receivedAt: day(s(fd, 'receivedAt')), createdBy: a.id } });
  await recalc(orderId);
  await audit(a.orgId, a.id, 'order_payment', p.id, 'create', { orderId, amount });
  refresh();
}

export async function deletePayment(fd: FormData) {
  const a = await requireBiz();
  const p = await prisma.orderPayment.findFirstOrThrow({ where: { id: s(fd, 'id'), orgId: a.orgId } });
  await prisma.orderPayment.delete({ where: { id: p.id } });
  await recalc(p.orderId);
  await audit(a.orgId, a.id, 'order_payment', p.id, 'delete', { amount: Number(p.amount) });
  refresh();
}

/* ---------------- expenses ---------------- */
const expenseInput = (fd: FormData): ex.ExpenseInput => ({
  date: s(fd, 'date') ? day(s(fd, 'date')) : null,
  category: s(fd, 'category') || 'other',
  description: s(fd, 'description') || s(fd, 'category'),
  amount: num(fd, 'amount'),
  method: s(fd, 'method') || null,
  ref: s(fd, 'ref') || null,
  employeeId: s(fd, 'employeeId') || null,
  orderId: s(fd, 'orderId') || null,
});
const filesOf = (fd: FormData) => fd.getAll('receipts').filter((f): f is File => f instanceof File && f.size > 0);
const OK = {
  added: { en: 'Expense added.', bn: 'খরচ যোগ হয়েছে।' },
  saved: { en: 'Changes saved.', bn: 'পরিবর্তন সংরক্ষণ হয়েছে।' },
  status: { en: 'Status updated.', bn: 'অবস্থা হালনাগাদ হয়েছে।' },
  deleted: { en: 'Expense deleted.', bn: 'খরচ মুছে ফেলা হয়েছে।' },
  receipt: { en: 'Receipt removed.', bn: 'রসিদ সরানো হয়েছে।' },
  paid: { en: 'Approved expenses marked paid.', bn: 'অনুমোদিত খরচ পরিশোধিত হয়েছে।' },
  claim: { en: 'Claim submitted for approval.', bn: 'দাবি অনুমোদনের জন্য জমা হয়েছে।' },
  withdrawn: { en: 'Claim withdrawn.', bn: 'দাবি প্রত্যাহার করা হয়েছে।' },
};
const STATUSES = ['pending', 'approved', 'paid', 'rejected'] as const;
const refreshAll = () => {
  refresh();
  revalidatePath('/[locale]/studio/expenses', 'page');
};

export async function addExpense(fd: FormData) {
  const a = await requireBiz();
  await orBack(async () => {
    const st = z.enum(STATUSES).catch('paid').parse(s(fd, 'status'));
    await ex.addExpense(a, expenseInput(fd), st, filesOf(fd));
  }, OK.added);
  refreshAll();
}

export async function editExpense(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => ex.updateExpense(a, s(fd, 'id'), expenseInput(fd), filesOf(fd)), OK.saved);
  refreshAll();
}

export async function reviewExpense(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => ex.reviewExpense(a, s(fd, 'id'), z.enum(STATUSES).parse(s(fd, 'status')), s(fd, 'note') || null), OK.status);
  refreshAll();
}

export async function deleteExpense(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => ex.deleteExpense(a, s(fd, 'id')), OK.deleted);
  refreshAll();
}

export async function removeReceipt(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => ex.removeReceipt(a, s(fd, 'id'), s(fd, 'key')), OK.receipt);
  refreshAll();
}

export async function payAllApproved(fd: FormData) {
  const a = await requireBiz();
  await orBack(() => ex.payAllApproved(a, s(fd, 'employeeId'), s(fd, 'method') || null), OK.paid);
  refreshAll();
}

/* ---------------- staff self-service ---------------- */
async function staff() {
  const a = await getActor();
  if (!a || a.clientId) throw new Error('Not allowed');
  return a;
}

/** Any staff member can claim an expense for themselves; it starts as pending and reviewers are notified. */
export async function claimExpense(fd: FormData) {
  await orBack(async () => ex.claimExpense(await staff(), expenseInput(fd), filesOf(fd)), OK.claim);
  refreshAll();
}

export async function editMyClaim(fd: FormData) {
  await orBack(async () => ex.updateExpense(await staff(), s(fd, 'id'), expenseInput(fd), filesOf(fd), true), OK.saved);
  refreshAll();
}

export async function withdrawClaim(fd: FormData) {
  await orBack(async () => ex.deleteExpense(await staff(), s(fd, 'id'), true), OK.withdrawn);
  refreshAll();
}

export async function removeMyReceipt(fd: FormData) {
  await orBack(async () => ex.removeReceipt(await staff(), s(fd, 'id'), s(fd, 'key'), true), OK.receipt);
  refreshAll();
}
