import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireActor } from '@/lib/session';
import { loadPost } from '@/lib/social';
import { PostReview } from '@/components/social/PostReview';

export const dynamic = 'force-dynamic';

/** Client sees the exact post per account and approves or asks for changes. */
export default async function PortalPost({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { locale, id } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  if (!actor.clientId) notFound();
  const post = await loadPost(actor.orgId, id, actor.clientId);
  if (!post || post.status === 'draft' || post.status === 'in_review') notFound();
  return (
    <div className="space-y-3">
      <Link className="text-sm text-teal-700 underline" href={`/${locale}/portal/social`}>← {locale === 'bn' ? 'সব পোস্ট' : 'All posts'}</Link>
      <h1 className="text-xl font-semibold">{post.name}</h1>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      <PostReview locale={locale} actor={actor} post={post} area="portal" />
    </div>
  );
}
