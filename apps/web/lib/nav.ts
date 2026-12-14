import { prisma } from '@ams/db';
import type { Actor } from '@ams/domain';
import type { NavGroup } from '@/components/Sidebar';
import { canBusiness, navAreas } from './areas';
import { isInboxUser } from './inbox';

/** Sidebar menu for this user: only areas and pages their role can open. */
export async function buildNav(actor: Actor & { clientId?: string | null }, locale: string, unread: number): Promise<NavGroup[]> {
  const bn = locale === 'bn';
  const L = (en: string, b: string) => (bn ? b : en);
  const h = (p: string) => `/${locale}${p}`;
  const areas = navAreas(actor);
  const groups: NavGroup[] = [];

  if (areas.includes('studio')) {
    const openThreads = isInboxUser(actor) ? await prisma.inboxThread.count({ where: { orgId: actor.orgId, status: 'open' } }).catch(() => 0) : 0;
    groups.push({
      title: L('Studio', 'স্টুডিও'),
      items: [
        { href: h('/studio'), label: L('Job board', 'কাজের বোর্ড'), icon: 'board' },
        { href: h('/studio/jobs'), label: L('All jobs', 'সব কাজ'), icon: 'list' },
        { href: h('/studio/briefs/new'), label: L('New brief', 'নতুন ব্রিফ'), icon: 'pen' },
        { href: h('/studio/tasks'), label: L('Tasks', 'টাস্ক'), icon: 'check' },
        { href: h('/studio/performance'), label: L('Performance', 'পারফরম্যান্স'), icon: 'chart' },
        { href: h('/studio/voice'), label: L('AI voice', 'AI ভয়েস'), icon: 'mic' },
        { href: h('/studio/expenses'), label: L('My expenses', 'আমার খরচ'), icon: 'receipt' },
      ],
    });
    groups.push({
      title: L('Social & clients', 'সোশ্যাল ও ক্লায়েন্ট'),
      items: [
        { href: h('/studio/social'), label: L('Calendar', 'ক্যালেন্ডার'), icon: 'calendar' },
        { href: h('/studio/social/new'), label: L('New post', 'নতুন পোস্ট'), icon: 'plus' },
        { href: h('/studio/social/accounts'), label: L('Accounts', 'অ্যাকাউন্ট'), icon: 'link' },
        { href: h('/studio/social/analytics'), label: L('Analytics', 'অ্যানালিটিক্স'), icon: 'chart' },
        { href: h('/studio/links'), label: L('Links & QR', 'লিংক ও QR'), icon: 'link' },
        ...(isInboxUser(actor)
          ? [
              { href: h('/studio/inbox'), label: L('Inbox', 'ইনবক্স'), icon: 'chat', badge: openThreads },
              { href: h('/studio/reports'), label: L('Client reports', 'ক্লায়েন্ট রিপোর্ট'), icon: 'report' },
            ]
          : []),
        { href: h('/studio/telegram'), label: 'Telegram', icon: 'send' },
      ],
    });
  }
  if (areas.includes('portal')) {
    groups.push({
      title: L('My portal', 'আমার পোর্টাল'),
      items: [
        { href: h('/portal'), label: L('My jobs', 'আমার কাজ'), icon: 'film' },
        { href: h('/portal/social'), label: L('Social posts', 'সোশ্যাল পোস্ট'), icon: 'calendar' },
        { href: h('/portal/reports'), label: L('Monthly reports', 'মাসিক রিপোর্ট'), icon: 'report' },
      ],
    });
  }
  if (canBusiness(actor)) {
    groups.push({
      title: L('Business', 'ব্যবসা'),
      items: [
        { href: h('/business'), label: L('Profit & loss', 'লাভ-ক্ষতি'), icon: 'coins' },
        { href: h('/business/orders'), label: L('Orders', 'অর্ডার'), icon: 'bag' },
        { href: h('/business/services'), label: L('Services', 'সার্ভিস'), icon: 'tools' },
        { href: h('/business/expenses'), label: L('Expenses', 'খরচ'), icon: 'wallet' },
        { href: h('/business/employees'), label: L('Employees', 'কর্মী'), icon: 'users' },
      ],
    });
  }
  if (areas.includes('admin')) {
    groups.push({
      title: L('Admin', 'অ্যাডমিন'),
      items: [
        { href: h('/admin'), label: L('Overview', 'সারসংক্ষেপ'), icon: 'home' },
        { href: h('/admin/users'), label: L('Users', 'ব্যবহারকারী'), icon: 'users' },
        { href: h('/admin/clients'), label: L('Clients', 'ক্লায়েন্ট'), icon: 'building' },
        { href: h('/admin/rates'), label: L('Rate card', 'রেট কার্ড'), icon: 'tag' },
        { href: h('/admin/prompts'), label: L('AI prompts', 'AI প্রম্পট'), icon: 'spark' },
        { href: h('/admin/integrations'), label: L('API keys', 'API কী'), icon: 'key' },
        { href: h('/admin/server'), label: L('Server', 'সার্ভার'), icon: 'server' },
        { href: h('/admin/audit'), label: L('Audit log', 'অডিট লগ'), icon: 'eye' },
      ],
    });
  }
  groups.push({ title: L('Me', 'আমি'), items: [{ href: h('/notifications'), label: L('Notifications', 'নোটিফিকেশন'), icon: 'bell', badge: unread }] });
  return groups;
}
