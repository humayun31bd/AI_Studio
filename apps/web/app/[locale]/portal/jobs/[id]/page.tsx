import { JobDetail } from '@/components/JobDetail';
import { ReviewLink } from '@/components/review/ReviewLink';
import { requireActor } from '@/lib/session';

export default async function PortalJob({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { locale, id } = await params;
  const { error } = await searchParams;
  const actor = await requireActor(locale);
  return (
    <div className="space-y-4">
      <ReviewLink locale={locale} area="portal" jobId={id} actor={actor} />
      <JobDetail locale={locale} area="portal" jobId={id} actor={actor} error={error} />
    </div>
  );
}
