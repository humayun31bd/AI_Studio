import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { BriefForm } from '@/components/BriefForm';

export default async function Portal({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations();
  const jobs = actor.clientId ? await prisma.job.findMany({ where: { orgId: actor.orgId, clientId: actor.clientId }, orderBy: { createdAt: 'desc' } }) : [];
  return (
    <div className="space-y-6">
      <section>
        <h1 className="mb-3 text-2xl font-semibold">{t('portal.title')}</h1>
        {jobs.length === 0 ? (
          <p className="card text-slate-500">{t('common.empty')}</p>
        ) : (
          <ul className="grid gap-2 md:grid-cols-2">
            {jobs.map((j) => (
              <li key={j.id}>
                <Link className="card block hover:ring-2 hover:ring-teal-600" href={`/${locale}/portal/jobs/${j.id}`}>
                  <b>{j.title}</b> <span className="badge">{j.code}</span>
                  <span className="block text-sm text-slate-500">{t(`stage.${j.stage}` as 'stage.brief')} · {j.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {actor.clientId && (
        <section>
          <h2 className="mb-3 text-xl font-semibold">{t('portal.newBrief')}</h2>
          <BriefForm locale={locale} area="portal" orgId={actor.orgId} fixedClientId={actor.clientId} />
        </section>
      )}
    </div>
  );
}
