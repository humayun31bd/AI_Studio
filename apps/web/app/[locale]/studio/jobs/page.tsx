import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { requireActor } from '@/lib/session';
import { DataGrid, type GridRow } from '@/components/DataGrid';

export const dynamic = 'force-dynamic';

/** Studio > All jobs: grid view of every job (the board is at /studio). */
export default async function JobsGrid({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations();
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const [jobs, clients] = await Promise.all([
    prisma.job.findMany({ where: { orgId: actor.orgId }, orderBy: { createdAt: 'desc' }, take: 3000 }),
    prisma.client.findMany({ where: { orgId: actor.orgId }, select: { id: true, nameEn: true, nameBn: true } }),
  ]);
  const cname = (id: string | null) => {
    const c = clients.find((x) => x.id === id);
    return c ? (bn ? c.nameBn || c.nameEn : c.nameEn) : '-';
  };
  const stage = (s: string) => {
    try {
      return t(`stage.${s}` as 'stage.brief');
    } catch {
      return s;
    }
  };
  const rows: GridRow[] = jobs.map((j) => ({
    id: j.id,
    href: `/${locale}/studio/jobs/${j.id}`,
    values: { code: j.code, title: j.title, client: cname(j.clientId), stage: stage(j.stage), status: j.status, created: j.createdAt.toISOString().slice(0, 10), updated: j.updatedAt.toISOString().slice(0, 10) },
    cells: { stage: <span className="badge">{stage(j.stage)}</span>, status: <span className="badge">{j.status}</span> },
  }));
  return (
    <DataGrid
      title={T('All jobs', 'সব কাজ')}
      bn={bn}
      exportName="jobs"
      toolbar={<>
        <Link className="btn" href={`/${locale}/studio/briefs/new`}>＋ {t('studio.newBrief')}</Link>
        <Link className="text-sm text-teal-700 underline" href={`/${locale}/studio`}>{T('Board view', 'বোর্ড ভিউ')}</Link>
      </>}
      columns={[
        { key: 'code', label: T('Code', 'কোড') },
        { key: 'title', label: T('Title', 'শিরোনাম') },
        { key: 'client', label: T('Client', 'ক্লায়েন্ট'), filter: true },
        { key: 'stage', label: T('Stage', 'ধাপ'), filter: true },
        { key: 'status', label: T('Status', 'অবস্থা'), filter: true, hideSm: true },
        { key: 'created', label: T('Created', 'তৈরি'), hideSm: true },
        { key: 'updated', label: T('Updated', 'আপডেট') },
      ]}
      rows={rows}
      defaultSort={{ key: 'updated', dir: 'desc' }}
      empty={t('studio.noJobs')}
    />
  );
}
