import Link from 'next/link';
import { JobDetail } from '@/components/JobDetail';
import { ReviewLink } from '@/components/review/ReviewLink';
import { requireActor } from '@/lib/session';
import { PRODUCERS } from '@/lib/production';

export default async function StudioJob({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { locale, id } = await params;
  const { error } = await searchParams;
  const actor = await requireActor(locale);
  const bn = locale === 'bn';
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <ReviewLink locale={locale} area="studio" jobId={id} actor={actor} />
        {!actor.clientId && actor.roles.some((r) => PRODUCERS.includes(r)) && (
          <Link href={`/${locale}/studio/jobs/${id}/production`} className="card flex flex-wrap items-center gap-2 hover:ring-2 hover:ring-teal-600">
            <b>✨ {bn ? 'প্রোডাকশন' : 'Production'}</b>
            <span className="text-xs text-slate-500">{bn ? 'স্ক্রিপ্ট, AI খসড়া, ভয়েস-ওভার, ক্যাপশন, রিসাইজ, AI ছবি' : 'Scripts, AI drafts, voice-over, captions, resize, AI images'}</span>
          </Link>
        )}
      </div>
      <JobDetail locale={locale} area="studio" jobId={id} actor={actor} error={error} />
    </div>
  );
}
