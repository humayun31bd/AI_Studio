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
  const waiting = actor.clientId ? await prisma.socialPost.count({ where: { orgId: actor.orgId, clientId: actor.clientId, status: 'client_review' } }) : 0;
  const reports = actor.clientId ? await prisma.clientReport.count({ where: { orgId: actor.orgId, clientId: actor.clientId, status: 'published' } }) : 0;
  return (
    <div className="space-y-6">
      {actor.clientId && (
        <Link href={`/${locale}/portal/social`} className={`card block hover:ring-2 hover:ring-teal-600 ${waiting ? 'border-purple-300 bg-purple-50' : ''}`}>
          <b>{locale === 'bn' ? 'সোশ্যাল পোস্ট' : 'Social posts'}</b>
          {waiting > 0 && <span className="badge ml-2 bg-purple-200 text-purple-900">{locale === 'bn' ? `${waiting}টি অনুমোদনের অপেক্ষায়` : `${waiting} waiting for approval`}</span>}
        </Link>
      )}
      {actor.clientId && reports > 0 && (
        <Link href={`/${locale}/portal/reports`} className="card block hover:ring-2 hover:ring-teal-600">
          <b>{locale === 'bn' ? 'মাসিক রিপোর্ট' : 'Monthly reports'}</b> <span className="badge ml-2">{reports}</span>
        </Link>
      )}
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
