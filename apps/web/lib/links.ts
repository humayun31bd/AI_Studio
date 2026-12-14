import { randomBytes } from 'node:crypto';
import { prisma, writeAudit, type TxActor } from '@ams/db';
import type { Actor } from '@ams/domain';
import { z } from 'zod';

type A = Actor & TxActor;

const LinkInput = z.object({
  targetUrl: z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), 'http(s) only'),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{3,32}$/, '3-32 letters, digits, _ or -').optional(),
  campaign: z.string().trim().max(120).optional(),
  label: z.string().trim().max(120).optional(),
  utmSource: z.string().trim().max(80).optional(),
  utmMedium: z.string().trim().max(80).optional(),
  utmCampaign: z.string().trim().max(80).optional(),
});

const staffOnly = (actor: A) => {
  if ((actor as { clientId?: string | null }).clientId) throw new Error('staff only');
};

/** Create a short link (+ its QR record). Code is random unless given. */
export async function createShortLink(actor: A, raw: unknown) {
  staffOnly(actor);
  const i = LinkInput.parse(raw);
  const code = i.code ?? randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 7);
  if (await prisma.shortLink.findUnique({ where: { code } })) throw new Error(`code "${code}" is already used`);
  const utm: Record<string, string> = {};
  if (i.utmSource) utm.utm_source = i.utmSource;
  if (i.utmMedium) utm.utm_medium = i.utmMedium;
  if (i.utmCampaign) utm.utm_campaign = i.utmCampaign;
  return prisma.$transaction(async (tx) => {
    const link = await tx.shortLink.create({ data: { orgId: actor.orgId, code, targetUrl: i.targetUrl, campaign: i.campaign ?? null, utm } });
    await tx.qrCode.create({ data: { orgId: actor.orgId, shortLinkId: link.id, label: i.label || i.campaign || code } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'short_link', entityId: link.id, action: 'create', after: { code, targetUrl: i.targetUrl, utm }, ip: actor.ip });
    return link;
  });
}

/** Delete a short link, its QR records and scan events. */
export async function deleteShortLink(actor: A, id: string) {
  staffOnly(actor);
  const link = await prisma.shortLink.findFirstOrThrow({ where: { id, orgId: actor.orgId } });
  await prisma.$transaction(async (tx) => {
    await tx.linkEvent.deleteMany({ where: { linkId: link.id } });
    await tx.qrCode.deleteMany({ where: { shortLinkId: link.id } });
    await tx.shortLink.delete({ where: { id: link.id } });
    await writeAudit(tx, { orgId: actor.orgId, actorId: actor.id, entity: 'short_link', entityId: link.id, action: 'delete', before: { code: link.code, targetUrl: link.targetUrl }, ip: actor.ip });
  });
}

/** Links with click/scan counts (all time + last 30 days). */
export async function listShortLinks(orgId: string) {
  const links = await prisma.shortLink.findMany({ where: { orgId }, orderBy: { createdAt: 'desc' }, take: 500 });
  const ids = links.map((l) => l.id);
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [all, recent, qrs] = await Promise.all([
    prisma.linkEvent.groupBy({ by: ['linkId', 'kind'], where: { linkId: { in: ids } }, _count: { _all: true } }),
    prisma.linkEvent.groupBy({ by: ['linkId'], where: { linkId: { in: ids }, at: { gte: since } }, _count: { _all: true } }),
    prisma.qrCode.findMany({ where: { orgId, shortLinkId: { in: ids } } }),
  ]);
  const n = (id: string, kind: string) => all.find((a) => a.linkId === id && a.kind === kind)?._count._all ?? 0;
  return links.map((l) => ({
    ...l,
    label: qrs.find((q) => q.shortLinkId === l.id)?.label ?? l.campaign ?? l.code,
    clicks: n(l.id, 'click'),
    scans: n(l.id, 'scan'),
    last30: recent.find((r) => r.linkId === l.id)?._count._all ?? 0,
  }));
}
