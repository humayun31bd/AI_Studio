'use server';
import bcrypt from 'bcryptjs';
import { prisma } from '@ams/db';
import { getActor } from '@/lib/session';
import { orBack } from '@/lib/action';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();

async function me() {
  const a = await getActor();
  if (!a) throw new Error('Please sign in again');
  return a;
}

export async function saveProfile(fd: FormData) {
  await orBack(
    async () => {
      const a = await me();
      const name = s(fd, 'name');
      if (name.length < 2) throw new Error('Name is too short');
      const phone = s(fd, 'phone');
      if (phone && !/^[+\d][\d\s-]{5,29}$/.test(phone)) throw new Error('Phone number looks wrong');
      const locale = s(fd, 'locale') === 'en' ? 'en' : 'bn';
      await prisma.user.update({ where: { id: a.id }, data: { name: name.slice(0, 120), phone: phone || null, locale } });
      await prisma.auditLog.create({ data: { orgId: a.orgId, actorId: a.id, entity: 'user', entityId: a.id, action: 'profile', after: { name, phone, locale } } });
    },
    { en: 'Profile saved.', bn: 'প্রোফাইল সংরক্ষণ হয়েছে।' },
  );
}

export async function changePassword(fd: FormData) {
  await orBack(
    async () => {
      const a = await me();
      const u = await prisma.user.findUniqueOrThrow({ where: { id: a.id } });
      if (!u.passwordHash || !(await bcrypt.compare(s(fd, 'current'), u.passwordHash))) throw new Error('Current password is wrong');
      const next = String(fd.get('next') ?? '');
      if (next.length < 8) throw new Error('New password must be 8+ characters');
      if (next !== String(fd.get('repeat') ?? '')) throw new Error('The two new passwords do not match');
      if (await bcrypt.compare(next, u.passwordHash)) throw new Error('New password must be different');
      await prisma.user.update({ where: { id: a.id }, data: { passwordHash: await bcrypt.hash(next, 10) } });
      await prisma.auditLog.create({ data: { orgId: a.orgId, actorId: a.id, entity: 'user', entityId: a.id, action: 'password_change' } });
    },
    { en: 'Password changed.', bn: 'পাসওয়ার্ড বদলানো হয়েছে।' },
  );
}
