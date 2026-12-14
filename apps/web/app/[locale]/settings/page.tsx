import Link from 'next/link';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { canBusiness, navAreas } from '@/lib/areas';
import { isInboxUser } from '@/lib/inbox';
import { Icon } from '@/components/Icon';
import { saveOrg } from './actions';

export const dynamic = 'force-dynamic';

type Card = { href: string; icon: string; title: [string, string]; desc: [string, string]; show: boolean };

/** Settings hub: every configuration page in one place, grouped, filtered by what this user may open. */
export default async function SettingsHub({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireActor(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const h = (p: string) => `/${locale}${p}`;
  const areas = navAreas(a);
  const admin = areas.includes('admin');
  const studio = areas.includes('studio');
  const biz = canBusiness(a);
  const inbox = isInboxUser(a);
  const org = await prisma.org.findUnique({ where: { id: a.orgId } });

  const sections: { title: [string, string]; cards: Card[] }[] = [
    {
      title: ['People & access', 'লোকজন ও অ্যাক্সেস'],
      cards: [
        { href: '/admin/users', icon: 'users', title: ['Users & roles', 'ব্যবহারকারী ও রোল'], desc: ['Logins, roles, password reset, deactivate', 'লগইন, রোল, পাসওয়ার্ড রিসেট, নিষ্ক্রিয়'], show: admin },
        { href: '/business/employees', icon: 'users', title: ['Employees', 'কর্মী'], desc: ['HR profiles, salary, payroll, payslips', 'এইচআর প্রোফাইল, বেতন, পে-রোল, পে-স্লিপ'], show: biz },
        { href: '/admin/clients', icon: 'building', title: ['Clients', 'ক্লায়েন্ট'], desc: ['Client companies and brands', 'ক্লায়েন্ট প্রতিষ্ঠান ও ব্র্যান্ড'], show: admin },
      ],
    },
    {
      title: ['Pricing & billing', 'দাম ও বিল'],
      cards: [
        { href: '/admin/rates', icon: 'tag', title: ['Rate card', 'রেট কার্ড'], desc: ['Prices used for quotes', 'কোটেশনের দাম'], show: admin },
        { href: '/business/services', icon: 'tools', title: ['Services', 'সার্ভিস'], desc: ['Service list, price, VAT for orders', 'অর্ডারের সার্ভিস, দাম, ভ্যাট'], show: biz },
      ],
    },
    {
      title: ['Social & messaging', 'সোশ্যাল ও মেসেজিং'],
      cards: [
        { href: '/studio/social/accounts', icon: 'link', title: ['Social accounts', 'সোশ্যাল অ্যাকাউন্ট'], desc: ['Connect Facebook, Instagram, YouTube, TikTok', 'ফেসবুক, ইনস্টাগ্রাম, ইউটিউব, টিকটক যুক্ত করুন'], show: studio },
        { href: '/studio/inbox/settings', icon: 'chat', title: ['Inbox settings', 'ইনবক্স সেটিংস'], desc: ['WhatsApp numbers, saved replies', 'হোয়াটসঅ্যাপ নম্বর, সংরক্ষিত উত্তর'], show: inbox },
        { href: '/studio/telegram', icon: 'send', title: ['Telegram', 'টেলিগ্রাম'], desc: ['Link your Telegram for alerts', 'নোটিফিকেশনের জন্য টেলিগ্রাম যুক্ত করুন'], show: studio && !a.clientId },
      ],
    },
    {
      title: ['AI & integrations', 'AI ও ইন্টিগ্রেশন'],
      cards: [
        { href: '/admin/integrations', icon: 'key', title: ['API keys', 'API কী'], desc: ['OpenRouter, ElevenLabs, fal, Meta, Google, TikTok', 'OpenRouter, ElevenLabs, fal, Meta, Google, TikTok'], show: admin },
        { href: '/admin/prompts', icon: 'spark', title: ['AI prompts', 'AI প্রম্পট'], desc: ['Prompt templates for AI drafts', 'AI খসড়ার প্রম্পট টেমপ্লেট'], show: admin },
      ],
    },
    {
      title: ['System', 'সিস্টেম'],
      cards: [
        { href: '/admin', icon: 'home', title: ['Admin overview', 'অ্যাডমিন সারসংক্ষেপ'], desc: ['Counts and integration status', 'সংখ্যা ও ইন্টিগ্রেশনের অবস্থা'], show: admin },
        { href: '/admin/server', icon: 'server', title: ['Server', 'সার্ভার'], desc: ['CPU, memory, disk, queue, worker', 'CPU, মেমরি, ডিস্ক, কিউ, ওয়ার্কার'], show: admin },
        { href: '/admin/audit', icon: 'eye', title: ['Audit log', 'অডিট লগ'], desc: ['Who changed what and when', 'কে কখন কী বদলেছে'], show: admin },
      ],
    },
    {
      title: ['My account', 'আমার অ্যাকাউন্ট'],
      cards: [
        { href: '/me', icon: 'user', title: ['My profile', 'আমার প্রোফাইল'], desc: ['Name, phone, language, password', 'নাম, ফোন, ভাষা, পাসওয়ার্ড'], show: true },
        { href: '/notifications', icon: 'bell', title: ['Notifications', 'নোটিফিকেশন'], desc: ['Your in-app alerts', 'আপনার অ্যাপ নোটিফিকেশন'], show: true },
      ],
    },
  ];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-[28px] leading-tight">{T('Settings', 'সেটিংস')}</h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{T('Everything you can configure, in one place.', 'যা কিছু কনফিগার করা যায়, সব এক জায়গায়।')}</p>
      </header>

      {admin && org && (
        <section className="space-y-3">
          <h2 className="eyebrow">{T('Organization', 'প্রতিষ্ঠান')}</h2>
          <form action={saveOrg} className="card grid gap-3 md:grid-cols-4 md:items-end">
            <label className="text-sm md:col-span-2">{T('Company name', 'প্রতিষ্ঠানের নাম')}<input className="input w-full" name="name" defaultValue={org.name} required maxLength={120} /></label>
            <label className="text-sm">{T('Currency', 'মুদ্রা')}<select className="input w-full" name="currency" defaultValue={org.currency}>{['BDT', 'USD', 'EUR', 'GBP', 'INR'].map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="text-sm">{T('Monthly AI budget (USD)', 'মাসিক AI বাজেট (USD)')}<input className="input w-full" name="aiBudgetUsd" type="number" min="0" step="1" defaultValue={String(org.aiBudgetUsd)} required /></label>
            <div className="md:col-span-4"><button className="btn">{T('Save', 'সংরক্ষণ')}</button></div>
          </form>
        </section>
      )}

      {sections.map((s) => {
        const cards = s.cards.filter((c) => c.show);
        if (!cards.length) return null;
        return (
          <section key={s.title[0]} className="space-y-3">
            <h2 className="eyebrow">{bn ? s.title[1] : s.title[0]}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map((c) => (
                <Link key={c.href} href={h(c.href)} className="card flex items-start gap-3 no-underline transition hover:shadow-md" style={{ color: 'var(--text)' }}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: 'var(--surface-3)', color: 'var(--accent)' }}><Icon name={c.icon} size={18} /></span>
                  <span className="min-w-0">
                    <span className="block font-semibold">{bn ? c.title[1] : c.title[0]}</span>
                    <span className="block text-xs" style={{ color: 'var(--muted)' }}>{bn ? c.desc[1] : c.desc[0]}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
