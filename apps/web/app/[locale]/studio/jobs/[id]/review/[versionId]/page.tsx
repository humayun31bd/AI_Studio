import { requireActor } from '@/lib/session';
import { ReviewRoom } from '@/components/review/ReviewRoom';

export const dynamic = 'force-dynamic';

export default async function StudioReviewVersion({ params, searchParams }: { params: Promise<{ locale: string; id: string; versionId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale, id, versionId } = await params;
  const actor = await requireActor(locale);
  return <ReviewRoom locale={locale} area="studio" jobId={id} versionId={versionId} actor={actor} sp={await searchParams} />;
}
