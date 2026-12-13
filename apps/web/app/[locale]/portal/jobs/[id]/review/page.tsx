import { requireActor } from '@/lib/session';
import { ReviewBoard } from '@/components/review/ReviewBoard';

export const dynamic = 'force-dynamic';

export default async function PortalReview({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale, id } = await params;
  const actor = await requireActor(locale);
  return <ReviewBoard locale={locale} area="portal" jobId={id} actor={actor} sp={await searchParams} />;
}
