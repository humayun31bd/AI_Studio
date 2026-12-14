/**
 * Employees + expenses rules against the real DB: claims with receipts, notifications, review flow,
 * locks on paid entries, owner edit/withdraw, pay-all, payslip, payroll idempotency.
 * Run: pnpm --filter @ams/web e2e:business
 */
import { prisma } from '@ams/db';
import * as ex from '../lib/expenses';
import * as emp from '../lib/employees';

const ORG = '00000000-0000-4000-8000-000000000001';
const ADMIN = { id: '00000000-0000-4000-8000-000000000400', orgId: ORG, roles: ['admin'] as const, ip: '10.0.0.1' };
const WRITER = { id: '00000000-0000-4000-8000-000000000403', orgId: ORG, roles: ['creator'] as const, ip: '10.0.0.2' };
const TAG = `e2e-biz-${Date.now()}`;

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}
async function rejects(p: Promise<unknown>, msg: string, re?: RegExp) {
  try {
    await p;
  } catch (e) {
    return assert(!re || re.test((e as Error).message), `${msg} (${(e as Error).message})`);
  }
  assert(false, msg);
}
const png = (name: string) => new File([Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], name, { type: 'image/png' });

async function main() {
  console.log('claims');
  const before = await prisma.notification.count({ where: { orgId: ORG, kind: 'expense.claim' } });
  const c = await ex.claimExpense(WRITER, { category: 'travel', description: `${TAG} rickshaw`, amount: 250, method: 'cash' }, [png('ticket.png')]);
  assert(c.status === 'pending' && c.employeeId === WRITER.id, 'claim is pending, for the claimant');
  assert(ex.receiptsOf(c.receipts).length === 1, 'receipt stored');
  assert((await prisma.notification.count({ where: { orgId: ORG, kind: 'expense.claim' } })) > before, 'reviewers notified');
  await rejects(ex.claimExpense(WRITER, { category: 'travel', description: 'x', amount: 0 }), 'zero amount rejected', /more than 0/);
  await rejects(ex.claimExpense(WRITER, { category: 'travel', description: 'x', amount: 5 }, [new File(['MZ'], 'virus.exe', { type: 'application/x-msdownload' })]), 'non image/pdf receipt rejected', /images or PDF/);

  console.log('owner edit / withdraw');
  await ex.updateExpense(WRITER, c.id, { category: 'travel', description: `${TAG} rickshaw + bus`, amount: 300 }, [png('bus.png')], true);
  let e = await prisma.expense.findUniqueOrThrow({ where: { id: c.id } });
  assert(Number(e.amount) === 300 && ex.receiptsOf(e.receipts).length === 2, 'owner edited pending claim and added a receipt');
  const other = await ex.claimExpense(WRITER, { category: 'food', description: `${TAG} tea`, amount: 40 });
  await ex.deleteExpense(WRITER, other.id, true);
  assert(!(await prisma.expense.findUnique({ where: { id: other.id } })), 'owner withdrew a pending claim');

  console.log('review flow');
  await rejects(ex.reviewExpense(ADMIN, c.id, 'paid'), 'cannot jump pending -> paid', /Cannot change/);
  await rejects(ex.reviewExpense(ADMIN, c.id, 'rejected', ''), 'reject needs a reason', /reason/);
  await ex.reviewExpense(ADMIN, c.id, 'rejected', 'No receipt date');
  e = await prisma.expense.findUniqueOrThrow({ where: { id: c.id } });
  assert(e.status === 'rejected' && e.note === 'No receipt date', 'rejected with reason');
  assert(!!(await prisma.notification.findFirst({ where: { userId: WRITER.id, kind: 'expense.rejected' }, orderBy: { createdAt: 'desc' } })), 'claimant told about rejection');
  await ex.reviewExpense(ADMIN, c.id, 'pending');
  await ex.reviewExpense(ADMIN, c.id, 'approved');
  await rejects(ex.updateExpense(WRITER, c.id, { category: 'travel', description: 'x', amount: 1 }, [], true), 'owner cannot edit after approval', /own pending/);
  await rejects(ex.deleteExpense(WRITER, c.id, true), 'owner cannot withdraw after approval');

  console.log('pay all + locks');
  const c2 = await ex.claimExpense(WRITER, { category: 'software', description: `${TAG} font`, amount: 700 });
  await ex.reviewExpense(ADMIN, c2.id, 'approved');
  const paid = await ex.payAllApproved(ADMIN, WRITER.id, 'bkash');
  assert(paid.count >= 2 && paid.total >= 1000, `paid all approved (${paid.count}, ৳${paid.total})`);
  e = await prisma.expense.findUniqueOrThrow({ where: { id: c.id } });
  assert(e.status === 'paid' && !!e.paidAt && e.method === 'bkash', 'paid with timestamp + method');
  await rejects(ex.deleteExpense(ADMIN, c.id), 'paid expense cannot be deleted', /cannot be deleted/);
  await rejects(ex.updateExpense(ADMIN, c.id, { category: 'travel', description: 'x', amount: 1 }), 'paid expense is locked', /locked/);
  await ex.reviewExpense(ADMIN, c.id, 'approved', 'wrong amount');
  e = await prisma.expense.findUniqueOrThrow({ where: { id: c.id } });
  assert(e.status === 'approved' && e.paidAt === null, 're-opened paid -> approved clears paidAt');

  console.log('self-approval');
  const own = await ex.claimExpense(WRITER, { category: 'travel', description: `${TAG} self`, amount: 10 });
  await rejects(ex.reviewExpense({ ...WRITER, roles: ['finance'] }, own.id, 'approved'), 'cannot approve own claim', /own claim/);

  console.log('payroll + payslip');
  const month = '2001-01'; // far past month so the run does not touch real payroll
  const r1 = await emp.runPayroll(ADMIN, month);
  const r2 = await emp.runPayroll(ADMIN, month);
  assert(r2.created === 0 && r2.skipped >= r1.created, `payroll re-run creates nothing (${r1.created} then ${r2.created})`);
  await prisma.expense.deleteMany({ where: { orgId: ORG, category: 'salary', description: 'Salary 2001-01' } });
  const slip = await ex.payslip(ORG, WRITER.id, new Date().toISOString().slice(0, 7));
  assert(slip.reimb.some((x) => x.id === c2.id), 'payslip lists reimbursed claim');
  assert(Math.abs(slip.total - (slip.earningsTotal + slip.reimbTotal)) < 0.01 && Math.abs(slip.paid + slip.unpaid - slip.total) < 0.01, 'payslip totals add up');
  assert(!slip.reimb.some((x) => x.id === own.id), 'pending claim not on payslip');

  // cleanup test rows (payroll rows from this run stay out: only delete our tagged claims)
  await prisma.expense.deleteMany({ where: { orgId: ORG, description: { startsWith: TAG } } });
  console.log('\nE2E BUSINESS PASS');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
