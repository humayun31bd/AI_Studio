'use server';
import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@ams/db';
import { requireAdmin } from './guard';

async function audit(orgId: string, actorId: string, entity: string, entityId: string, action: string, after?: unknown) {
  await prisma.auditLog.create({ data: { orgId, actorId, entity, entityId, action, after: after === undefined ? undefined : (after as object) } });
}

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();

export async function createUser(fd: FormData) {
  const a = await requireAdmin();
  const p = z.object({ name: z.string().min(1), email: z.string().email(), password: z.string().min(8), roleId: z.string().uuid() })
    .parse({ name: s(fd, 'name'), email: s(fd, 'email').toLowerCase(), password: s(fd, 'password'), roleId: s(fd, 'roleId') });
  const role = await prisma.role.findFirstOrThrow({ where: { id: p.roleId, orgId: a.orgId } });
  const u = await prisma.user.create({ data: { orgId: a.orgId, name: p.name, email: p.email, passwordHash: await bcrypt.hash(p.password, 10), languages: ['bn', 'en'], createdBy: a.id } });
  await prisma.userRole.create({ data: { orgId: a.orgId, userId: u.id, roleId: role.id } });
  await audit(a.orgId, a.id, 'user', u.id, 'create', { email: p.email, role: role.key });
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function setUserRole(fd: FormData) {
  const a = await requireAdmin();
  const userId = s(fd, 'userId'), roleId = s(fd, 'roleId');
  const u = await prisma.user.findFirstOrThrow({ where: { id: userId, orgId: a.orgId } });
  const role = await prisma.role.findFirstOrThrow({ where: { id: roleId, orgId: a.orgId } });
  if (u.id === a.id && role.rbac !== 'admin') throw new Error('You cannot remove your own admin role');
  await prisma.$transaction([
    prisma.userRole.deleteMany({ where: { userId: u.id } }),
    prisma.userRole.create({ data: { orgId: a.orgId, userId: u.id, roleId: role.id } }),
  ]);
  await audit(a.orgId, a.id, 'user', u.id, 'set_role', { role: role.key });
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function resetPassword(fd: FormData) {
  const a = await requireAdmin();
  const userId = s(fd, 'userId'), pw = s(fd, 'password');
  if (pw.length < 8) throw new Error('Password must be at least 8 characters');
  const u = await prisma.user.findFirstOrThrow({ where: { id: userId, orgId: a.orgId } });
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(pw, 10) } });
  await audit(a.orgId, a.id, 'user', u.id, 'reset_password');
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function toggleUser(fd: FormData) {
  const a = await requireAdmin();
  const u = await prisma.user.findFirstOrThrow({ where: { id: s(fd, 'userId'), orgId: a.orgId } });
  if (u.id === a.id) throw new Error('You cannot deactivate yourself');
  const deletedAt = u.deletedAt ? null : new Date();
  await prisma.user.update({ where: { id: u.id }, data: { deletedAt } });
  await audit(a.orgId, a.id, 'user', u.id, deletedAt ? 'deactivate' : 'activate');
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function saveClient(fd: FormData) {
  const a = await requireAdmin();
  const data = { nameEn: s(fd, 'nameEn'), nameBn: s(fd, 'nameBn') || s(fd, 'nameEn'), email: s(fd, 'email') || null, phone: s(fd, 'phone') || null, address: s(fd, 'address') || null };
  if (!data.nameEn) throw new Error('Name is required');
  const id = s(fd, 'id');
  if (id) {
    await prisma.client.updateMany({ where: { id, orgId: a.orgId }, data });
    await audit(a.orgId, a.id, 'client', id, 'update', data);
  } else {
    const c = await prisma.client.create({ data: { ...data, orgId: a.orgId, createdBy: a.id } });
    await audit(a.orgId, a.id, 'client', c.id, 'create', data);
  }
  revalidatePath('/[locale]/admin/clients', 'page');
}

export async function toggleClient(fd: FormData) {
  const a = await requireAdmin();
  const c = await prisma.client.findFirstOrThrow({ where: { id: s(fd, 'id'), orgId: a.orgId } });
  await prisma.client.update({ where: { id: c.id }, data: { deletedAt: c.deletedAt ? null : new Date() } });
  await audit(a.orgId, a.id, 'client', c.id, c.deletedAt ? 'restore' : 'archive');
  revalidatePath('/[locale]/admin/clients', 'page');
}

export async function saveRate(fd: FormData) {
  const a = await requireAdmin();
  const p = z.object({ unitPrice: z.coerce.number().min(0), vatPct: z.coerce.number().min(0).max(100) }).parse({ unitPrice: s(fd, 'unitPrice'), vatPct: s(fd, 'vatPct') });
  const id = s(fd, 'id');
  await prisma.rateCard.updateMany({ where: { id, orgId: a.orgId }, data: { unitPrice: p.unitPrice.toFixed(2), vatPct: p.vatPct.toFixed(2) } });
  await audit(a.orgId, a.id, 'rate_card', id, 'update', p);
  revalidatePath('/[locale]/admin/rates', 'page');
}
