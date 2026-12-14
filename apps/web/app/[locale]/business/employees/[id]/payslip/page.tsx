import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@ams/db';
import { Payslip } from '@/components/business/Payslip';
import { requireBiz } from '../../../guard';

export const dynamic = 'force-dynamic';

export default async function EmployeePayslip({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { locale, id } = await params;
  const sp = await searchParams;
  const a = await requireBiz(locale);
  const bn = locale === 'bn';
  const u = await prisma.user.findFirst({ where: { id, orgId: a.orgId, clientId: null } });
  if (!u) notFound();
  const org = await prisma.org.findUnique({ where: { id: a.orgId } });
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? '') ? sp.month! : new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7);
  return (
    <div className="space-y-3">
      <Link href={`/${locale}/business/employees/${id}`} className="text-sm no-underline print:hidden" style={{ color: 'var(--muted)' }}>← {u.name}</Link>
      <Payslip orgId={a.orgId} employeeId={id} month={month} bn={bn} orgName={org?.name ?? ''} />
    </div>
  );
}
