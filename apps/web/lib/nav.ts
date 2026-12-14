import { prisma } from '@ams/db';
import type { Actor } from '@ams/domain';
import type { NavGroup } from '@/components/Sidebar';
import { canBusiness, navAreas } from './areas';
import { isInboxUser } from './inbox';

/**
 * Sidebar menu for this user, grouped by job-to-be-done: Work, Social, Team, Business, Settings, Me.
 * Only pages the user's role can open are listed. Rarely used admin pages live on the Settings hub.
 */
export async function buildNav(actor: Actor & { clientId?: string | null }, locale: string, unread: number): Promise<NavGroup[]> {
  const bn = locale === 'bn';
  const L = (en: string, b: string) => (bn ? b : en);
  const h = (p: string) => `/${locale}${p}`;
  const areas = navAreas(actor);
  const isAdmin = areas.includes('admin');
  const biz = canBusiness(actor);
  const groups: NavGroup[] = [];

  if (areas.includes('studio')) {
    const inbox = isInboxUser(actor);
    const openThreads = inbox ? await prisma.inboxThread.count({ where: { orgId: actor.orgId, status: 'open' } }).catch(() => 0) : 0;
    groups.push({
      id: 'work',
      title: L('Work', 'কাজ'),
      items: [
        { href: h('/studio'), label: L('Job board', 'কাজের বোর্ড'), icon: 'board' },
        { href: h('/studio/jobs'), label: L('All jobs', 'সব কাজ'), icon: 'list' },
        { href: h('/studio/briefs/new'), label: L('New brief', 'নতুন ব্রিফ'), icon: 'pen' },
        { href: h('/studio/tasks'), label: L('Tasks', 'টাস্ক'), icon: 'check' },
        { href: h('/studio/voice'), label: L('AI voice', 'AI ভয়েস'), icon: 'mic' },
      ],
    });
    groups.push({
      id: 'social',
      title: L('Social & clients', 'সোশ্যাল ও ক্লায়েন্ট'),
      items: [
        { href: h('/studio/social'), label: L('Calendar', 'ক্যালেন্ডার'), icon: 'calendar' },
        { href: h('/studio/social/new'), label: L('New post', 'নতুন পোস্ট'), icon: 'plus' },
        ...(inbox ? [{ href: h('/studio/inbox'), label: L('Inbox', 'ইনবক্স'), icon: 'chat', badge: openThreads }] : []),
        { href: h('/studio/social/analytics'), label: L('Analytics', 'অ্যানালিটিক্স'), icon: 'chart' },
        ...(inbox ? [{ href: h('/studio/reports'), label: L('Client reports', 'ক্লায়েন্ট রিপোর্ট'), icon: 'report' }] : []),
        { href: h('/studio/links'), label: L('Links & QR', 'লিংক ও QR'), icon: 'qr' },
      ],
    });
    groups.push({
      id: 'team',
      title: L('Team', 'টিম'),
      items: [
        { href: h('/studio/performance'), label: L('Performance', 'পারফরম্যান্স'), icon: 'chart' },
        ...(biz ? [{ href: h('/business/employees'), label: L('Employees', 'কর্মী'), icon: 'users' }] : []),
      ],
    });
  }
  if (areas.includes('portal')) {
    groups.push({
      id: 'portal',
      title: L('My portal', 'আমার পোর্টাল'),
      items: [
        { href: h('/portal'), label: L('My jobs', 'আমার কাজ'), icon: 'film' },
        { href: h('/portal/social'), label: L('Social posts', 'সোশ্যাল পোস্ট'), icon: 'calendar' },
        { href: h('/portal/reports'), label: L('Monthly reports', 'মাসিক রিপোর্ট'), icon: 'report' },
      ],
    });
  }
  if (biz) {
    groups.push({
      id: 'business',
      title: L('Business', 'ব্যবসা'),
      items: [
        { href: h('/business'), label: L('Profit & loss', 'লাভ-ক্ষতি'), icon: 'coins' },
        { href: h('/business/orders'), label: L('Orders', 'অর্ডার'), icon: 'bag' },
        { href: h('/business/expenses'), label: L('Expenses', 'খরচ'), icon: 'wallet' },
        { href: h('/business/services'), label: L('Services', 'সার্ভিস'), icon: 'tools' },
      ],
    });
  }
  if (isAdmin || biz || areas.includes('studio')) {
    groups.push({
      id: 'settings',
      title: L('Settings', 'সেটিংস'),
      items: [
        { href: h('/settings'), label: L('All settings', 'সব সেটিংস'), icon: 'settings' },
        ...(isAdmin
          ? [
              { href: h('/admin/users'), label: L('Users & roles', 'ব্যবহারকারী ও রোল'), icon: 'users' },
              { href: h('/admin/clients'), label: L('Clients', 'ক্লায়েন্ট'), icon: 'building' },
              { href: h('/admin/integrations'), label: L('API keys', 'API কী'), icon: 'key' },
            ]
          : []),
      ],
    });
  }
  const staff = !actor.clientId;
  groups.push({
    id: 'me',
    title: L('Me', 'আমি'),
    items: [
      { href: h('/notifications'), label: L('Notifications', 'নোটিফিকেশন'), icon: 'bell', badge: unread },
      { href: h('/me'), label: L('My profile', 'আমার প্রোফাইল'), icon: 'user' },
      ...(staff && areas.includes('studio')
        ? [
            { href: h('/studio/expenses'), label: L('My expenses', 'আমার খরচ'), icon: 'receipt' },
            { href: h('/studio/payslip'), label: L('My payslip', 'আমার পে-স্লিপ'), icon: 'payslip' },
            { href: h('/studio/telegram'), label: 'Telegram', icon: 'send' },
          ]
        : []),
    ],
  });
  return groups.filter((g) => g.items.length);
}
