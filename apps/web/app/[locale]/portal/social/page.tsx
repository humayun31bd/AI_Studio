import Link from 'next/link';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { STATUS_COLOR, statusText, dhakaInput } from '@/components/social/ui';

export const dynamic = 'force-dynamic';

/** Client portal: posts waiting for approval and upcoming/published posts. */
export default async function PortalSocial({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  if (!actor.clientId) return <p className="card text-slate-500">{bn ? 'শুধু ক্লায়েন্টদের জন্য' : 'For clients only'}</p>;
  const posts = await prisma.socialPost.findMany({
    where: { orgId: actor.orgId, clientId: actor.clientId, status: { notIn: ['draft', 'in_review'] } },
    orderBy: [{ scheduledAt: 'desc' }],
    take: 100,
  });
  const waiting = posts.filter((p) => p.status === 'client_review');
  const rest = posts.filter((p) => p.status !== 'client_review');
  const row = (p: (typeof posts)[number]) => (
    <li key={p.id} className="flex flex-wrap items-center gap-2 border-t py-2 text-sm">
      <span className={`badge ${STATUS_COLOR[p.status]}`}>{statusText(p.status, locale)}</span>
      <Link className="inline-block py-0.5 font-semibold hover:underline" href={`/${locale}/portal/social/${p.id}`}>{p.name}</Link>
      {p.scheduledAt && <span className="text-slate-500">{dhakaInput(p.scheduledAt).replace('T', ' ')}</span>}
    </li>
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{bn ? 'সোশ্যাল পোস্ট' : 'Social posts'}</h1>
      <section className="card">
        <h2 className="mb-2 font-semibold">{bn ? 'আপনার অনুমোদনের অপেক্ষায়' : 'Waiting for your approval'} ({waiting.length})</h2>
        {waiting.length === 0 ? <p className="text-sm text-slate-500">{bn ? 'কিছু নেই' : 'Nothing waiting'}</p> : <ul>{waiting.map(row)}</ul>}
      </section>
      <section className="card">
        <h2 className="mb-2 font-semibold">{bn ? 'সিডিউলড ও প্রকাশিত' : 'Scheduled and published'}</h2>
        {rest.length === 0 ? <p className="text-sm text-slate-500">{bn ? 'কিছু নেই' : 'Nothing yet'}</p> : <ul>{rest.map(row)}</ul>}
      </section>
    </div>
  );
}
