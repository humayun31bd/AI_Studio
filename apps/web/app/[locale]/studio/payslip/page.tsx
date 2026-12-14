import Link from 'next/link';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { Payslip } from '@/components/business/Payslip';

export const dynamic = 'force-dynamic';

/** Staff see their own monthly payslip. */
export default async function MyPayslip({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ month?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const a = await requireActor(locale);
  const bn = locale === 'bn';
  if (a.clientId) return <p className="card">{bn ? 'শুধু স্টাফদের জন্য' : 'Staff only'}</p>;
  const org = await prisma.org.findUnique({ where: { id: a.orgId } });
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? '') ? sp.month! : new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7);
  return (
    <div className="space-y-3">
      <Link href={`/${locale}/studio/expenses`} className="text-sm no-underline print:hidden" style={{ color: 'var(--muted)' }}>← {bn ? 'আমার খরচ' : 'My expenses'}</Link>
      <Payslip orgId={a.orgId} employeeId={a.id} month={month} bn={bn} orgName={org?.name ?? ''} />
    </div>
  );
}
