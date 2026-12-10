import { JobDetail } from '@/components/JobDetail';
import { requireActor } from '@/lib/session';

export default async function PortalJob({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { locale, id } = await params;
  const { error } = await searchParams;
  const actor = await requireActor(locale);
  return <JobDetail locale={locale} area="portal" jobId={id} actor={actor} error={error} />;
}
