export const metadata = { title: 'Terms of service' };

/** Public terms (required by TikTok/Meta app review). */
export default async function Terms({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const bn = locale === 'bn';
  const S: [string, string][] = [
    ['AI Media Studio is a content production and social publishing tool operated by ARGG for its staff and clients.', 'AI Media Studio হলো ARGG পরিচালিত কনটেন্ট প্রোডাকশন ও সোশ্যাল পাবলিশিং টুল, স্টাফ ও ক্লায়েন্টদের জন্য।'],
    ['You may connect only social accounts you own or are authorized to manage. You are responsible for content you approve for publishing and must follow each network\'s rules.', 'শুধু নিজের বা পরিচালনার অনুমতি থাকা অ্যাকাউন্ট যুক্ত করবেন। অনুমোদিত কনটেন্টের দায় আপনার এবং প্রতিটি নেটওয়ার্কের নিয়ম মানতে হবে।'],
    ['Posts are published only after approval and at the time you schedule. Network outages or policy changes can delay or block a post; we retry and notify you.', 'অনুমোদনের পর নির্ধারিত সময়ে পোস্ট প্রকাশ হয়। নেটওয়ার্কের সমস্যায় দেরি হলে আমরা আবার চেষ্টা করি ও জানাই।'],
    ['You can disconnect accounts at any time. See the privacy policy for how data is handled.', 'যেকোনো সময় অ্যাকাউন্ট বিচ্ছিন্ন করতে পারেন। ডেটা ব্যবহারের জন্য প্রাইভেসি পলিসি দেখুন।'],
    ['Contact: info@arggbd.com', 'যোগাযোগ: info@arggbd.com'],
  ];
  return (
    <article className="card mx-auto max-w-3xl space-y-3">
      <h1 className="text-2xl font-semibold">{bn ? 'ব্যবহারের শর্তাবলি' : 'Terms of service'}</h1>
      <ol className="list-decimal space-y-2 pl-5 text-sm">{S.map(([en, b]) => <li key={en}>{bn ? b : en}</li>)}</ol>
    </article>
  );
}
