export const NET_LABEL: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', test: 'Test' };
export const NET_COLOR: Record<string, string> = {
  facebook: 'bg-blue-100 text-blue-800',
  instagram: 'bg-pink-100 text-pink-800',
  youtube: 'bg-red-100 text-red-800',
  tiktok: 'bg-slate-800 text-white',
  test: 'bg-slate-100 text-slate-700',
};
export const STATUS_COLOR: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-700',
  in_review: 'bg-amber-100 text-amber-800',
  client_review: 'bg-purple-100 text-purple-800',
  changes_requested: 'bg-orange-100 text-orange-800',
  approved: 'bg-teal-100 text-teal-800',
  scheduled: 'bg-sky-100 text-sky-800',
  publishing: 'bg-sky-200 text-sky-900',
  published: 'bg-green-100 text-green-800',
  partially_published: 'bg-yellow-100 text-yellow-800',
  failed: 'bg-red-100 text-red-800',
};
export const STATUS_LABEL: Record<string, [string, string]> = {
  draft: ['Draft', 'খসড়া'],
  in_review: ['In review', 'রিভিউতে'],
  client_review: ['Client review', 'ক্লায়েন্ট রিভিউ'],
  changes_requested: ['Changes requested', 'পরিবর্তন চাওয়া'],
  approved: ['Approved', 'অনুমোদিত'],
  scheduled: ['Scheduled', 'সিডিউলড'],
  publishing: ['Publishing', 'প্রকাশ হচ্ছে'],
  published: ['Published', 'প্রকাশিত'],
  partially_published: ['Partly published', 'আংশিক প্রকাশিত'],
  failed: ['Failed', 'ব্যর্থ'],
};
export const statusText = (s: string, locale: string) => (STATUS_LABEL[s] ?? [s, s])[locale === 'bn' ? 1 : 0];

/** Dhaka wall-clock helpers (UTC+6, no DST). */
export const toDhaka = (d: Date) => new Date(d.getTime() + 6 * 3600_000);
export const dhakaDay = (d: Date) => toDhaka(d).toISOString().slice(0, 10);
export const dhakaTime = (d: Date) => toDhaka(d).toISOString().slice(11, 16);
export const dhakaInput = (d: Date | null | undefined) => (d ? toDhaka(d).toISOString().slice(0, 16) : '');
