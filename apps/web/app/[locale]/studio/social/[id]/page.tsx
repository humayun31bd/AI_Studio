import { notFound } from 'next/navigation';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { loadPost } from '@/lib/social';
import { PostEditor } from '@/components/social/PostEditor';
import { PostReview } from '@/components/social/PostReview';

export const dynamic = 'force-dynamic';

export default async function PostPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { locale, id } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const post = await loadPost(actor.orgId, id);
  if (!post) notFound();
  const bn = locale === 'bn';
  const audit = await prisma.auditLog.findMany({ where: { orgId: actor.orgId, entityId: { in: [post.id, ...post.publications.map((p) => p.id)] } }, orderBy: { createdAt: 'desc' }, take: 30 });
  const users = await prisma.user.findMany({ where: { orgId: actor.orgId, id: { in: audit.map((a) => a.actorId).filter(Boolean) as string[] } }, select: { id: true, name: true } });
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">{post.name}</h1>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      {sp.saved && !sp.error && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{bn ? 'সেভ হয়েছে' : 'Saved'}</p>}
      <PostReview locale={locale} actor={actor} post={post} area="studio" />
      <PostEditor locale={locale} actor={actor} post={post} />
      <section className="card" aria-labelledby="hist">
        <h2 id="hist" className="mb-2 font-semibold">{bn ? 'ইতিহাস (অডিট)' : 'History (audit)'}</h2>
        <ul className="text-xs text-slate-600">
          {audit.map((a) => <li key={a.id}>{a.createdAt.toISOString().slice(0, 16)} · {a.entity} · {a.action} · {users.find((u) => u.id === a.actorId)?.name ?? (a.actorId ? a.actorId.slice(0, 8) : 'system')}</li>)}
        </ul>
      </section>
    </div>
  );
}
