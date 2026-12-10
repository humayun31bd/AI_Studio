import type { Prisma } from '@prisma/client';

/** Next per-org-per-year code, e.g. MS-2026-0001 / INV-2026-0001. Run inside a transaction. */
export async function nextCode(
  tx: Prisma.TransactionClient,
  orgId: string,
  prefix: 'MS' | 'INV' | 'ORD',
  year = new Date().getFullYear(),
): Promise<string> {
  const like = `${prefix}-${year}-%`;
  // Advisory lock per org+prefix avoids duplicate numbers under concurrency.
  await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `${orgId}:${prefix}:${year}`);
  const table = prefix === 'MS' ? 'jobs' : prefix === 'INV' ? 'invoices' : 'orders';
  const col = prefix === 'MS' ? 'code' : 'no';
  const rows = await tx.$queryRawUnsafe<{ max: string | null }[]>(
    `SELECT max(${col}) as max FROM ${table} WHERE org_id = $1::uuid AND ${col} LIKE $2`,
    orgId,
    like,
  );
  const last = rows[0]?.max ? Number(rows[0].max.split('-')[2]) : 0;
  return `${prefix}-${year}-${String(last + 1).padStart(4, '0')}`;
}
