import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { budgetStatus } from '@ams/ai';
import { requireActor } from '@/lib/session';

const STAGES = ['brief', 'assignment', 'production', 'review', 'publish', 'any'] as const;

export default async function StudioBoard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations();
  const jobs = await prisma.job.findMany({ where: { orgId: actor.orgId }, orderBy: { createdAt: 'desc' }, take: 200 });
  const clients = await prisma.client.findMany({ where: { orgId: actor.orgId } });
  const budget = await budgetStatus(prisma, actor.orgId);
  const openThreads = actor.clientId ? 0 : await prisma.inboxThread.count({ where: { orgId: actor.orgId, status: 'open' } });
  const cname = (id: string | null) => {
    const c = clients.find((x) => x.id === id);
    return c ? (locale === 'bn' ? c.nameBn : c.nameEn) : '-';
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{t('studio.title')}</h1>
        <Link className="btn" href={`/${locale}/studio/briefs/new`}>{t('studio.newBrief')}</Link>
        <Link className="btn-ghost" href={`/${locale}/studio/social`}>{locale === 'bn' ? 'সোশ্যাল' : 'Social'}</Link>
        <Link className="btn-ghost" href={`/${locale}/studio/inbox`}>{locale === 'bn' ? 'ইনবক্স' : 'Inbox'}{openThreads > 0 && <span className="badge ml-1 bg-blue-600 text-white">{openThreads}</span>}</Link>
        <Link className="btn-ghost" href={`/${locale}/studio/reports`}>{locale === 'bn' ? 'রিপোর্ট' : 'Reports'}</Link>
        <Link className="btn-ghost" href={`/${locale}/studio/telegram`}>Telegram</Link>
        <Link className="btn-ghost" href={`/${locale}/studio/tasks`}>{t('board.title')}</Link>
        <Link className="btn-ghost" href={`/${locale}/studio/voice`}>{locale === 'bn' ? 'AI ভয়েস' : 'AI Voice'}</Link>
        <Link className="btn-ghost" href={`/${locale}/studio/expenses`}>{locale === 'bn' ? 'আমার খরচ' : 'My expenses'}</Link>
        <span className={`ml-auto badge ${budget.alert ? 'bg-red-100 text-red-800' : ''}`}>
          {t('studio.aiCost')}: ${budget.spent.toFixed(2)} / ${budget.cap}
        </span>
      </div>
      {jobs.length === 0 ? (
        <p className="card text-slate-500">{t('studio.noJobs')}</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
          {STAGES.map((s) => (
            <section key={s} className="rounded-xl bg-slate-100 p-2" aria-label={t(`stage.${s}`)}>
              <h2 className="mb-2 text-sm font-semibold">{t(`stage.${s}`)}</h2>
              <ul className="space-y-2">
                {jobs.filter((j) => j.stage === s).map((j) => (
                  <li key={j.id}>
                    <Link href={`/${locale}/studio/jobs/${j.id}`} className="block rounded-lg bg-white p-2 text-sm shadow-sm hover:ring-2 hover:ring-teal-600">
                      <span className="block font-semibold">{j.title}</span>
                      <span className="text-xs text-slate-500">{j.code} · {cname(j.clientId)} · {j.status}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
