'use server';
import { z } from 'zod';
import { prisma } from '@ams/db';
import { getActor } from '@/lib/session';
import { orBack } from '@/lib/action';

export async function saveOrg(fd: FormData) {
  await orBack(
    async () => {
      const a = await getActor();
      if (!a || !a.roles.includes('admin')) throw new Error('Only admins can change organization settings');
      const data = z
        .object({
          name: z.string().trim().min(2, 'Company name is too short').max(120),
          currency: z.enum(['BDT', 'USD', 'EUR', 'GBP', 'INR']),
          aiBudgetUsd: z.coerce.number().min(0, 'Budget cannot be negative').max(100000),
        })
        .parse({ name: fd.get('name'), currency: fd.get('currency'), aiBudgetUsd: fd.get('aiBudgetUsd') });
      const before = await prisma.org.findUniqueOrThrow({ where: { id: a.orgId } });
      await prisma.org.update({ where: { id: a.orgId }, data: { name: data.name, currency: data.currency, aiBudgetUsd: data.aiBudgetUsd.toFixed(2) } });
      await prisma.auditLog.create({
        data: { orgId: a.orgId, actorId: a.id, entity: 'org', entityId: a.orgId, action: 'update', before: { name: before.name, currency: before.currency, aiBudgetUsd: Number(before.aiBudgetUsd) }, after: data },
      });
    },
    { en: 'Organization settings saved.', bn: 'প্রতিষ্ঠানের সেটিংস সংরক্ষণ হয়েছে।' },
  );
}
