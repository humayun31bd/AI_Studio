import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { suggestSlot } from '@/lib/social';
import { PostEditor } from '@/components/social/PostEditor';

export const dynamic = 'force-dynamic';

export default async function NewPost({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ client?: string; date?: string; error?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  const clients = await prisma.client.findMany({ where: { orgId: actor.orgId, deletedAt: null }, orderBy: { nameEn: 'asc' } });
  const clientId = sp.client && clients.some((c) => c.id === sp.client) ? sp.client : clients[0]?.id;
  const suggested = clientId && !sp.date ? (await suggestSlot(actor.orgId, clientId)).at : undefined;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-semibold">{bn ? 'নতুন পোস্ট' : 'New post'}</h1>
      {sp.error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{sp.error}</p>}
      <form className="flex flex-wrap items-end gap-2">
        {sp.date && <input type="hidden" name="date" value={sp.date} />}
        <label><span className="label">{bn ? 'ক্লায়েন্ট বদলান' : 'Switch client'}</span>
          <select className="input" name="client" defaultValue={clientId}>
            {clients.map((c) => <option key={c.id} value={c.id}>{bn ? c.nameBn : c.nameEn}</option>)}
          </select>
        </label>
        <button className="btn-ghost">OK</button>
      </form>
      <PostEditor locale={locale} actor={actor} post={null} clientId={clientId} date={sp.date} suggested={suggested} />
    </div>
  );
}
