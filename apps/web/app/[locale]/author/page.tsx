import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { formatBDT, toMinor } from '@ams/domain';
import { requireActor } from '@/lib/session';

export default async function AuthorPortal({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations('author');
  const authorId = actor.authorId ?? '__none__';
  const contribs = await prisma.bookContributor.findMany({ where: { orgId: actor.orgId, authorId }, include: { book: { include: { skus: true } } } });
  const contracts = await prisma.contract.findMany({ where: { orgId: actor.orgId, authorId } });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      {contribs.length === 0 && <p className="card text-slate-500">-</p>}
      <ul className="grid gap-3 md:grid-cols-2">
        {contribs.map((c) => {
          const k = contracts.find((x) => x.bookId === c.bookId);
          return (
            <li key={c.id} className="card">
              <b lang="bn">{c.book.titleBn}</b> <span className="text-slate-500">/ {c.book.titleEn}</span>
              <div className="text-sm">{c.role} · <span className="badge">{c.book.status}</span></div>
              {k && (
                <div className="mt-2 text-sm">
                  {t('contract')}: {k.model} · {t('advanceRemaining')}: {formatBDT(toMinor(k.advanceRemaining.toFixed(2)), locale as 'bn' | 'en')}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
