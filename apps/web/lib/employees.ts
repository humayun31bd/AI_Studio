import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@ams/db';

/** Employee management core (HR profile, optional login, payroll). Server actions wrap these; e2e calls them directly. */
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern', 'freelancer'] as const;
type By = { id: string; orgId: string };

export interface EmployeeInput {
  name: string; phone?: string | null; employeeCode?: string | null; designation?: string | null; department?: string | null; employmentType?: string | null;
  joinedOn?: Date | null; monthlySalary?: number | null; nid?: string | null; address?: string | null; emergencyContact?: string | null; hrNotes?: string | null;
}

const clean = (p: EmployeeInput) => {
  const type = (EMPLOYMENT_TYPES as readonly string[]).includes(p.employmentType ?? '') ? p.employmentType! : 'full_time';
  if (!p.name?.trim()) throw new Error('Name is required');
  if (p.monthlySalary != null && (!Number.isFinite(p.monthlySalary) || p.monthlySalary < 0)) throw new Error('Salary must be 0 or more');
  return {
    name: p.name.trim(), phone: p.phone || null, employeeCode: p.employeeCode || null, designation: p.designation || null, department: p.department || null,
    employmentType: type, isFreelancer: type === 'freelancer', joinedOn: p.joinedOn ?? null,
    monthlySalary: p.monthlySalary != null ? (Math.round(p.monthlySalary * 100) / 100).toFixed(2) : null,
    nid: p.nid || null, address: p.address || null, emergencyContact: p.emergencyContact || null, hrNotes: p.hrNotes || null,
  };
};
const audit = (by: By, entityId: string, action: string, after?: object) =>
  prisma.auditLog.create({ data: { orgId: by.orgId, actorId: by.id, entity: 'employee', entityId, action, after } });

async function nextCode(orgId: string) {
  const codes = await prisma.user.findMany({ where: { orgId, employeeCode: { startsWith: 'EMP-' } }, select: { employeeCode: true } });
  const max = Math.max(0, ...codes.map((c) => Number(c.employeeCode!.slice(4)) || 0));
  return `EMP-${String(max + 1).padStart(3, '0')}`;
}

/** Login is optional: without email+password+role the person exists only for HR and expenses. */
export async function createEmployee(by: By, p: EmployeeInput, login?: { email?: string; password?: string; roleId?: string }) {
  const data = clean(p);
  const email = login?.email?.trim().toLowerCase() || `staff-${randomUUID().slice(0, 8)}@noemail.local`;
  if (await prisma.user.findFirst({ where: { orgId: by.orgId, email } })) throw new Error('Email already in use');
  const pw = login?.password ?? '';
  if (pw && pw.length < 8) throw new Error('Password must be 8+ characters');
  if (data.employeeCode && (await prisma.user.findFirst({ where: { orgId: by.orgId, employeeCode: data.employeeCode } }))) throw new Error('Employee ID already in use');
  const u = await prisma.user.create({
    data: { ...data, employeeCode: data.employeeCode ?? (await nextCode(by.orgId)), orgId: by.orgId, email, passwordHash: pw ? await bcrypt.hash(pw, 10) : null, languages: ['bn', 'en'], createdBy: by.id },
  });
  if (pw && login?.roleId) {
    const role = await prisma.role.findFirst({ where: { id: login.roleId, orgId: by.orgId, rbac: { notIn: ['client'] }, key: { notIn: ['client', 'author'] } } });
    if (role) await prisma.userRole.create({ data: { orgId: by.orgId, userId: u.id, roleId: role.id } });
  }
  await audit(by, u.id, 'create', { name: u.name, code: u.employeeCode });
  return u;
}

export async function updateEmployee(by: By, id: string, p: EmployeeInput) {
  const data = clean(p);
  if (data.employeeCode && (await prisma.user.findFirst({ where: { orgId: by.orgId, employeeCode: data.employeeCode, id: { not: id } } }))) throw new Error('Employee ID already in use');
  const r = await prisma.user.updateMany({ where: { id, orgId: by.orgId, clientId: null, authorId: null }, data });
  if (!r.count) throw new Error('Employee not found');
  await audit(by, id, 'update', data);
}

/** Mark as left / rehire. Leaving also blocks login (deletedAt). */
export async function toggleEmployee(by: By, id: string) {
  if (id === by.id) throw new Error('You cannot deactivate yourself');
  const u = await prisma.user.findFirst({ where: { id, orgId: by.orgId, clientId: null, authorId: null } });
  if (!u) throw new Error('Employee not found');
  await prisma.user.update({ where: { id }, data: { deletedAt: u.deletedAt ? null : new Date() } });
  await audit(by, id, u.deletedAt ? 'rehire' : 'leave');
  return !u.deletedAt; // true = now left
}

/**
 * Delete an employee for good. Only allowed when nothing references them (expenses, tasks, ratings, logins used
 * for work); otherwise the books and history would break, so the user is told to mark them as left instead.
 */
export async function deleteEmployee(by: By, id: string) {
  if (id === by.id) throw new Error('You cannot delete yourself');
  const u = await prisma.user.findFirst({ where: { id, orgId: by.orgId, clientId: null, authorId: null } });
  if (!u) throw new Error('Employee not found');
  const [exp, assign, subs, logs, ratings, reports] = await Promise.all([
    prisma.expense.count({ where: { orgId: by.orgId, employeeId: id } }),
    prisma.taskAssignment.count({ where: { userId: id } }),
    prisma.taskSubmission.count({ where: { submittedBy: id } }),
    prisma.timeLog.count({ where: { userId: id } }),
    prisma.taskRating.count({ where: { raterId: id } }),
    prisma.user.count({ where: { reportToId: id } }),
  ]);
  const used = exp + assign + subs + logs + ratings + reports;
  if (used) throw new Error(`${u.name} has ${used} linked records (expenses, tasks or reports). Use "Mark as left" instead of delete.`);
  await prisma.$transaction([
    prisma.userRole.deleteMany({ where: { userId: id } }),
    prisma.notification.deleteMany({ where: { userId: id } }),
    prisma.user.delete({ where: { id } }),
  ]);
  await audit(by, id, 'delete', { name: u.name, code: u.employeeCode });
}

/** One salary expense per active employee with a salary for `month` (YYYY-MM). Already-paid employees are skipped, so re-running is safe. */
export async function runPayroll(by: By, month: string, opts: { status?: 'paid' | 'approved'; method?: string | null } = {}) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Pick a month');
  const [y, m] = month.split('-').map(Number);
  const from = new Date(Date.UTC(y!, m! - 1, 1)), to = new Date(Date.UTC(y!, m!, 0));
  const staff = await prisma.user.findMany({ where: { orgId: by.orgId, deletedAt: null, clientId: null, authorId: null, monthlySalary: { gt: 0 }, OR: [{ joinedOn: null }, { joinedOn: { lte: to } }] } });
  const done = await prisma.expense.findMany({ where: { orgId: by.orgId, category: 'salary', status: { not: 'rejected' }, date: { gte: from, lte: to }, employeeId: { in: staff.map((u) => u.id) } }, select: { employeeId: true } });
  const skip = new Set(done.map((d) => d.employeeId));
  const todo = staff.filter((u) => !skip.has(u.id));
  if (todo.length)
    await prisma.expense.createMany({
      data: todo.map((u) => ({ orgId: by.orgId, date: to, category: 'salary', description: `Salary ${month}`, amount: u.monthlySalary!, employeeId: u.id, status: opts.status ?? 'paid', paidAt: (opts.status ?? 'paid') === 'paid' ? new Date() : null, reviewedBy: by.id, createdBy: by.id, method: opts.method || null })),
    });
  await audit(by, by.orgId, 'payroll', { month, created: todo.length, skipped: skip.size });
  return { created: todo.length, skipped: skip.size, total: todo.reduce((t, u) => t + Number(u.monthlySalary), 0) };
}

/** Approved + paid cost for one employee: month / year / all-time and by category. */
export async function employeeCost(orgId: string, id: string, now = new Date()) {
  const rows = await prisma.expense.findMany({ where: { orgId, employeeId: id, status: { in: ['approved', 'paid'] } }, select: { date: true, amount: true, category: true } });
  const ym = now.toISOString().slice(0, 7);
  const sum = (f: (d: string) => boolean) => rows.filter((r) => f(r.date.toISOString())).reduce((t, r) => t + Number(r.amount), 0);
  const byCategory: Record<string, number> = {};
  for (const r of rows) byCategory[r.category] = (byCategory[r.category] ?? 0) + Number(r.amount);
  return { month: sum((d) => d.startsWith(ym)), year: sum((d) => d.startsWith(ym.slice(0, 4))), all: sum(() => true), byCategory };
}
