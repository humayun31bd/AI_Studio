import { redirect } from 'next/navigation';
import { getActor } from '@/lib/session';
import { canBusiness } from '@/lib/areas';

export async function requireBiz(locale = 'bn') {
  const a = await getActor();
  if (!a) redirect(`/${locale}/login`);
  if (!canBusiness(a)) redirect(`/${locale}/forbidden`);
  return a;
}

export const EXPENSE_CATEGORIES = [
  ['salary', 'Salary', 'বেতন'],
  ['bonus', 'Bonus', 'বোনাস'],
  ['commission', 'Commission', 'কমিশন'],
  ['freelancer', 'Freelancer', 'ফ্রিল্যান্সার'],
  ['travel', 'Travel / transport', 'যাতায়াত'],
  ['food', 'Food / entertainment', 'খাবার / আপ্যায়ন'],
  ['software', 'Software / subscriptions', 'সফটওয়্যার'],
  ['ai_api', 'AI API credits', 'AI API খরচ'],
  ['ads', 'Ads / boosting', 'বিজ্ঞাপন / বুস্ট'],
  ['equipment', 'Equipment', 'যন্ত্রপাতি'],
  ['rent', 'Rent', 'ভাড়া'],
  ['utilities', 'Utilities / internet', 'বিদ্যুৎ / ইন্টারনেট'],
  ['other', 'Other', 'অন্যান্য'],
] as const;
export const EMPLOYEE_COST = ['salary', 'bonus', 'commission', 'freelancer'];
export const PAY_METHODS = ['cash', 'bkash', 'nagad', 'rocket', 'bank', 'card', 'other'] as const;
import { EMPLOYMENT_TYPES } from '@/lib/employees';
export { EMPLOYMENT_TYPES };
export const empType = (k: string | null | undefined, bn: boolean) =>
  (({ full_time: ['Full-time', 'ফুল-টাইম'], part_time: ['Part-time', 'পার্ট-টাইম'], contract: ['Contract', 'চুক্তিভিত্তিক'], intern: ['Intern', 'ইন্টার্ন'], freelancer: ['Freelancer', 'ফ্রিল্যান্সার'] }) as Record<string, [string, string]>)[k ?? '']?.[bn ? 1 : 0] ?? (k || '-');
export const ORDER_STATUS = ['draft', 'confirmed', 'in_progress', 'delivered', 'completed', 'cancelled'] as const;
export const SERVICE_CATEGORIES = ['video', 'reel', 'design', 'social', 'content', 'ads', 'branding', 'photo', 'voice', 'other'] as const;

export const tk = (v: unknown) => '৳' + Number(v ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const catName = (k: string, bn: boolean) => {
  const c = EXPENSE_CATEGORIES.find((x) => x[0] === k);
  return c ? (bn ? c[2] : c[1]) : k;
};
export const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : '');
