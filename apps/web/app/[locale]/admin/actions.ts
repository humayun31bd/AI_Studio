'use server';
import bcrypt from 'bcryptjs';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@ams/db';
import { orBack } from '@/lib/action';
import { requireAdmin } from './guard';

async function audit(orgId: string, actorId: string, entity: string, entityId: string, action: string, after?: unknown) {
  await prisma.auditLog.create({ data: { orgId, actorId, entity, entityId, action, after: after === undefined ? undefined : (after as object) } });
}

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const M = (en: string, bn: string) => ({ en, bn });

export async function createUser(fd: FormData) {
  const a = await requireAdmin();
  await orBack(async () => {
    const p = z.object({ name: z.string().min(1, 'Name is required'), email: z.string().email('Valid email required'), password: z.string().min(8, 'Password must be at least 8 characters'), roleId: z.string().uuid('Pick a role') })
      .parse({ name: s(fd, 'name'), email: s(fd, 'email').toLowerCase(), password: s(fd, 'password'), roleId: s(fd, 'roleId') });
    if (await prisma.user.findFirst({ where: { email: p.email } })) throw new Error('That email is already in use');
    const role = await prisma.role.findFirstOrThrow({ where: { id: p.roleId, orgId: a.orgId } });
    const u = await prisma.user.create({ data: { orgId: a.orgId, name: p.name, email: p.email, passwordHash: await bcrypt.hash(p.password, 10), languages: ['bn', 'en'], createdBy: a.id } });
    await prisma.userRole.create({ data: { orgId: a.orgId, userId: u.id, roleId: role.id } });
    await audit(a.orgId, a.id, 'user', u.id, 'create', { email: p.email, role: role.key });
  }, M('User created.', 'ব্যবহারকারী তৈরি হয়েছে।'));
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function setUserRole(fd: FormData) {
  const a = await requireAdmin();
  await orBack(async () => {
    const userId = s(fd, 'userId'), roleId = s(fd, 'roleId');
    const u = await prisma.user.findFirstOrThrow({ where: { id: userId, orgId: a.orgId } });
    const role = await prisma.role.findFirstOrThrow({ where: { id: roleId, orgId: a.orgId } });
    if (u.id === a.id && role.rbac !== 'admin') throw new Error('You cannot remove your own admin role');
    await prisma.$transaction([
      prisma.userRole.deleteMany({ where: { userId: u.id } }),
      prisma.userRole.create({ data: { orgId: a.orgId, userId: u.id, roleId: role.id } }),
    ]);
    await audit(a.orgId, a.id, 'user', u.id, 'set_role', { role: role.key });
  }, M('Role updated.', 'ভূমিকা হালনাগাদ হয়েছে।'));
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function resetPassword(fd: FormData) {
  const a = await requireAdmin();
  await orBack(async () => {
    const userId = s(fd, 'userId'), pw = s(fd, 'password');
    if (pw.length < 8) throw new Error('Password must be at least 8 characters');
    const u = await prisma.user.findFirstOrThrow({ where: { id: userId, orgId: a.orgId } });
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(pw, 10) } });
    await audit(a.orgId, a.id, 'user', u.id, 'reset_password');
  }, M('Password reset.', 'পাসওয়ার্ড রিসেট হয়েছে।'));
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function toggleUser(fd: FormData) {
  const a = await requireAdmin();
  await orBack(async () => {
    const u = await prisma.user.findFirstOrThrow({ where: { id: s(fd, 'userId'), orgId: a.orgId } });
    if (u.id === a.id) throw new Error('You cannot deactivate yourself');
    const deletedAt = u.deletedAt ? null : new Date();
    await prisma.user.update({ where: { id: u.id }, data: { deletedAt } });
    await audit(a.orgId, a.id, 'user', u.id, deletedAt ? 'deactivate' : 'activate');
  }, M('User status updated.', 'ব্যবহারকারীর অবস্থা হালনাগাদ হয়েছে।'));
  revalidatePath('/[locale]/admin/users', 'page');
}

export async function saveClient(fd: FormData) {
  const a = await requireAdmin();
  const id = s(fd, 'id');
  await orBack(async () => {
    const data = { nameEn: s(fd, 'nameEn'), nameBn: s(fd, 'nameBn') || s(fd, 'nameEn'), email: s(fd, 'email') || null, phone: s(fd, 'phone') || null, address: s(fd, 'address') || null };
    if (!data.nameEn) throw new Error('Name is required');
    if (id) {
      await prisma.client.updateMany({ where: { id, orgId: a.orgId }, data });
      await audit(a.orgId, a.id, 'client', id, 'update', data);
    } else {
      const c = await prisma.client.create({ data: { ...data, orgId: a.orgId, createdBy: a.id } });
      await audit(a.orgId, a.id, 'client', c.id, 'create', data);
    }
  }, id ? M('Client saved.', 'ক্লায়েন্ট সেভ হয়েছে।') : M('Client added.', 'ক্লায়েন্ট যোগ হয়েছে।'));
  revalidatePath('/[locale]/admin/clients', 'page');
}

export async function toggleClient(fd: FormData) {
  const a = await requireAdmin();
  await orBack(async () => {
    const c = await prisma.client.findFirstOrThrow({ where: { id: s(fd, 'id'), orgId: a.orgId } });
    await prisma.client.update({ where: { id: c.id }, data: { deletedAt: c.deletedAt ? null : new Date() } });
    await audit(a.orgId, a.id, 'client', c.id, c.deletedAt ? 'restore' : 'archive');
  }, M('Client status updated.', 'ক্লায়েন্টের অবস্থা হালনাগাদ হয়েছে।'));
  revalidatePath('/[locale]/admin/clients', 'page');
}

export async function saveRate(fd: FormData) {
  const a = await requireAdmin();
  await orBack(async () => {
    const p = z.object({ unitPrice: z.coerce.number().min(0), vatPct: z.coerce.number().min(0).max(100) }).parse({ unitPrice: s(fd, 'unitPrice'), vatPct: s(fd, 'vatPct') });
    const id = s(fd, 'id');
    await prisma.rateCard.updateMany({ where: { id, orgId: a.orgId }, data: { unitPrice: p.unitPrice.toFixed(2), vatPct: p.vatPct.toFixed(2) } });
    await audit(a.orgId, a.id, 'rate_card', id, 'update', p);
  }, M('Rate saved.', 'রেট সেভ হয়েছে।'));
  revalidatePath('/[locale]/admin/rates', 'page');
}
