export const metadata = { title: 'Privacy policy' };

/** Public privacy policy (required by Meta, Google and TikTok app review). */
export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const bn = locale === 'bn';
  const S: [string, string, string, string][] = [
    ['What we collect', 'আমরা কী সংগ্রহ করি', 'Account name, email and role for staff and clients; content (captions, images, videos) you upload; for connected social accounts: page/channel ID, name and access tokens; post statistics (views, likes, comments, shares).', 'স্টাফ ও ক্লায়েন্টের নাম, ইমেইল ও ভূমিকা; আপনার আপলোড করা কনটেন্ট; সংযুক্ত সোশ্যাল অ্যাকাউন্টের পেজ/চ্যানেল আইডি, নাম ও অ্যাক্সেস টোকেন; পোস্টের পরিসংখ্যান।'],
    ['How we use it', 'কীভাবে ব্যবহার করি', 'Only to plan, get approval for, publish and report on posts that you or your agency schedule. We do not sell data or use it for advertising.', 'শুধু আপনার বা আপনার এজেন্সির নির্ধারিত পোস্ট পরিকল্পনা, অনুমোদন, প্রকাশ ও রিপোর্টের জন্য। আমরা ডেটা বিক্রি বা বিজ্ঞাপনে ব্যবহার করি না।'],
    ['Storage and security', 'সংরক্ষণ ও নিরাপত্তা', 'Data is stored on our own server. Access tokens are encrypted (AES-256-GCM). Media links shared with social networks are signed and expire.', 'ডেটা আমাদের নিজস্ব সার্ভারে থাকে। অ্যাক্সেস টোকেন এনক্রিপ্ট করা (AES-256-GCM)। সোশ্যাল নেটওয়ার্কে দেওয়া মিডিয়া লিংক সাইন করা ও মেয়াদি।'],
    ['Sharing', 'শেয়ার', 'Content is sent only to the social network you choose (Facebook, Instagram, YouTube, TikTok) when a post is published.', 'পোস্ট প্রকাশের সময় শুধু আপনার বাছাই করা নেটওয়ার্কে কনটেন্ট পাঠানো হয়।'],
    ['Your choices and deletion', 'আপনার পছন্দ ও মুছে ফেলা', 'You can disconnect an account at any time in Studio > Social > Accounts, which deletes its tokens. You can also remove app access in your Facebook, Google or TikTok settings. To delete all your data, email us and we will do so within 30 days.', 'স্টুডিও > সোশ্যাল > অ্যাকাউন্ট থেকে যেকোনো সময় অ্যাকাউন্ট বিচ্ছিন্ন করলে টোকেন মুছে যায়। ফেসবুক, গুগল বা টিকটক সেটিংস থেকেও অ্যাক্সেস সরাতে পারেন। সব ডেটা মুছতে ইমেইল করুন, ৩০ দিনের মধ্যে মুছে দেব।'],
    ['Contact', 'যোগাযোগ', 'ARGG, Dhaka, Bangladesh. Email: info@arggbd.com', 'ARGG, ঢাকা, বাংলাদেশ। ইমেইল: info@arggbd.com'],
  ];
  return (
    <article className="card mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold">{bn ? 'প্রাইভেসি পলিসি' : 'Privacy policy'}</h1>
      <p className="text-sm text-slate-500">AI Media Studio · {bn ? 'সর্বশেষ হালনাগাদ' : 'Last updated'} 2026-12-13</p>
      {S.map(([h, hb, p, pb]) => (
        <section key={h}>
          <h2 className="font-semibold">{bn ? hb : h}</h2>
          <p className="text-sm">{bn ? pb : p}</p>
        </section>
      ))}
    </article>
  );
}
