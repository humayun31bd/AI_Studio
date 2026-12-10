import type { Prisma } from '@prisma/client';

export interface AuditInput {
  orgId: string;
  actorId?: string | null;
  entity: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

const json = (v: unknown) =>
  v === undefined ? undefined : (JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))) as Prisma.InputJsonValue);

/** Write an audit_log row. Call inside the same transaction as the mutation (CLAUDE.md rule 2). */
export async function writeAudit(tx: Prisma.TransactionClient, a: AuditInput) {
  await tx.auditLog.create({
    data: {
      orgId: a.orgId,
      actorId: a.actorId && /^[0-9a-f-]{36}$/i.test(a.actorId) ? a.actorId : null,
      entity: a.entity,
      entityId: a.entityId,
      action: a.action,
      before: json(a.before),
      after: json(a.after),
      ip: a.ip ?? null,
    },
  });
}

/** Emit a domain event into the transactional outbox. */
export async function emitEvent(
  tx: Prisma.TransactionClient,
  e: { orgId: string; type: string; entity: string; entityId: string; payload?: unknown },
) {
  await tx.outboxEvent.create({
    data: { orgId: e.orgId, type: e.type, entity: e.entity, entityId: e.entityId, payload: json(e.payload ?? {}) ?? {} },
  });
}
