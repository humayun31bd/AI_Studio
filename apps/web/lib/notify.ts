import { prisma, type Prisma } from '@ams/db';

type Db = Prisma.TransactionClient | typeof prisma;

/** In-app notification (owner decision 2026-12-13: app notifications only, no email). */
export async function notify(db: Db, n: { orgId: string; userId: string | null | undefined; kind: string; bn: string; en: string; link?: string }) {
  if (!n.userId) return;
  await db.notification.create({ data: { orgId: n.orgId, userId: n.userId, kind: n.kind, titleBn: n.bn, titleEn: n.en, link: n.link ?? null } });
}

export async function unreadCount(orgId: string, userId: string) {
  return prisma.notification.count({ where: { orgId, userId, readAt: null } });
}
