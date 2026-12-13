import { createHmac } from 'node:crypto';
import { prisma } from '@ams/db';
import type { Role } from '@ams/domain';
import { appUrl, telegramSend } from '@ams/channels';
import * as inbox from './inbox';
import type { SessionActor } from './session';

/**
 * Telegram staff bot. Commands only act for a linked staff user, with that user's roles.
 * Notifications are forwarded only if the user opted in (default off: in-app stays primary).
 */
export const telegramSecret = () => createHmac('sha256', process.env.TOKEN_ENC_KEY || process.env.AUTH_SECRET || 'dev').update('telegram-webhook').digest('hex').slice(0, 48);

async function actorFor(userId: string): Promise<SessionActor | null> {
  const u = await prisma.user.findFirst({ where: { id: userId, deletedAt: null, clientId: null }, include: { roles: { include: { role: true } } } });
  if (!u) return null;
  return { id: u.id, orgId: u.orgId, roles: u.roles.map((r) => r.role.rbac as Role), clientId: null, ip: 'telegram' } as SessionActor;
}

const HELP = [
  'AI Media Studio bot',
  '/inbox  - আমার/অ্যাসাইন না হওয়া খোলা মেসেজ',
  '/r <নম্বর> <উত্তর>  - তালিকার কথোপকথনে উত্তর পাঠান',
  '/notify on | off  - অ্যাপের নোটিফিকেশন এখানে পাঠানো',
  '/unlink  - এই টেলিগ্রাম আলাদা করুন',
].join('\n');

/** Handle one Telegram update; returns the reply text (also sent unless dryRun). */
export async function handleTelegramUpdate(update: any, opts: { dryRun?: boolean } = {}): Promise<string | null> {
  const msg = update?.message;
  if (!msg?.chat?.id || typeof msg.text !== 'string') return null;
  if (msg.chat.type !== 'private') return null;
  const chatId = String(msg.chat.id);
  const text = msg.text.trim();
  const say = async (t: string) => {
    if (!opts.dryRun) await telegramSend(chatId, t).catch(() => null);
    return t;
  };

  const start = /^\/start(?:\s+([a-f0-9]{6,20}))?$/i.exec(text);
  if (start) {
    if (!start[1]) return say(`${HELP}\n\nঅ্যাপে Studio > Telegram থেকে কোড নিয়ে /start <কোড> পাঠান।`);
    const l = await prisma.telegramLink.findUnique({ where: { code: start[1].toLowerCase() } });
    if (!l || !l.codeExpiresAt || l.codeExpiresAt < new Date()) return say('কোডটি ভুল বা মেয়াদ শেষ। অ্যাপ থেকে নতুন কোড নিন।');
    await prisma.telegramLink.updateMany({ where: { chatId, NOT: { id: l.id } }, data: { chatId: null } });
    await prisma.telegramLink.update({ where: { id: l.id }, data: { chatId, username: msg.from?.username ?? null, code: null, codeExpiresAt: null, linkedAt: new Date() } });
    await prisma.auditLog.create({ data: { orgId: l.orgId, actorId: l.userId, entity: 'telegram_link', entityId: l.id, action: 'link', after: { username: msg.from?.username ?? null } } });
    return say(`✓ যুক্ত হয়েছে।\n\n${HELP}`);
  }

  const link = await prisma.telegramLink.findUnique({ where: { chatId } });
  if (!link) return say('এই টেলিগ্রাম কোনো অ্যাকাউন্টে যুক্ত নয়। অ্যাপে Studio > Telegram থেকে কোড নিন।');
  const actor = await actorFor(link.userId);
  if (!actor) return say('অ্যাকাউন্ট নিষ্ক্রিয়।');

  if (/^\/help/i.test(text)) return say(HELP);
  if (/^\/unlink/i.test(text)) {
    await prisma.telegramLink.delete({ where: { id: link.id } });
    return say('আলাদা করা হয়েছে।');
  }
  const nt = /^\/notify\s+(on|off)$/i.exec(text);
  if (nt) {
    await inbox.telegramSetNotify(actor, nt[1]!.toLowerCase() === 'on');
    return say(nt[1]!.toLowerCase() === 'on' ? '✓ নোটিফিকেশন এখানে আসবে।' : 'নোটিফিকেশন বন্ধ।');
  }
  if (/^\/inbox/i.test(text)) {
    if (!inbox.isInboxUser(actor)) return say('ইনবক্স দেখার অনুমতি নেই।');
    const ts = await prisma.inboxThread.findMany({ where: { orgId: actor.orgId, status: 'open', OR: [{ assigneeId: actor.id }, { assigneeId: null }] }, orderBy: { lastMessageAt: 'desc' }, take: 8 });
    await prisma.telegramLink.update({ where: { id: link.id }, data: { state: { ...((link.state ?? {}) as object), list: ts.map((t) => t.id) } } });
    if (!ts.length) return say('কোনো খোলা মেসেজ নেই। 🎉');
    return say(ts.map((t, i) => `${i + 1}. [${t.provider}${t.priority === 'high' ? ' ‼' : ''}] ${t.contactName ?? t.contactHandle ?? '?'}: ${t.preview.slice(0, 80)}`).join('\n') + `\n\nউত্তর: /r <নম্বর> <লেখা>\n${appUrl()}/bn/studio/inbox`);
  }
  const r = /^\/r\s+(\d{1,2})\s+([\s\S]+)$/i.exec(text);
  if (r) {
    const list = ((link.state ?? {}) as { list?: string[] }).list ?? [];
    const id = list[Number(r[1]) - 1];
    if (!id) return say('আগে /inbox দিন, তারপর তালিকার নম্বর ব্যবহার করুন।');
    try {
      await inbox.reply(actor, id, { text: r[2]!.trim() });
      return say('✓ উত্তর কিউতে আছে, কিছুক্ষণের মধ্যে যাবে।');
    } catch (e) {
      return say(`✕ ${(e as Error).message.slice(0, 200)}`);
    }
  }
  return say(HELP);
}
