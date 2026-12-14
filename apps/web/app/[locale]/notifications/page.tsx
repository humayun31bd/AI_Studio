import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';

export const dynamic = 'force-dynamic';

async function markRead(locale: string, id: string | null) {
  'use server';
  const actor = await requireActor(locale);
  await prisma.notification.updateMany({ where: { orgId: actor.orgId, userId: actor.id, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
  revalidatePath(`/${locale}`, 'layout');
}

/** In-app notifications for the current user (no email). */
export default async function Notifications({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations();
  const items = await prisma.notification.findMany({ where: { orgId: actor.orgId, userId: actor.id }, orderBy: { createdAt: 'desc' }, take: 100 });
  const L = locale === 'bn' ? 'bn-BD' : 'en-GB';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{t('nav.notifications')}</h1>
        {items.some((n) => !n.readAt) && (
          <form action={markRead.bind(null, locale, null)}><button className="btn-ghost">{t('board.markAll')}</button></form>
        )}
      </div>
      {items.length === 0 ? (
        <p className="card text-slate-500">{t('board.none')}</p>
      ) : (
        <ul className="card divide-y p-0">
          {items.map((n) => (
            <li key={n.id} className={`flex items-center gap-3 p-3 text-sm ${n.readAt ? 'text-slate-500' : 'font-semibold'}`}>
              {!n.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-teal-600" aria-hidden="true" />}
              <span className="flex-1">
                {n.link ? <Link className="inline-block py-1 hover:underline" href={`/${locale}${n.link}`}>{locale === 'bn' ? n.titleBn : n.titleEn}</Link> : locale === 'bn' ? n.titleBn : n.titleEn}
                <span className="block text-xs font-normal text-slate-500">{n.createdAt.toLocaleString(L)}</span>
              </span>
              {!n.readAt && (
                <form action={markRead.bind(null, locale, n.id)}><button className="btn-ghost text-xs" aria-label="mark read">✓</button></form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
