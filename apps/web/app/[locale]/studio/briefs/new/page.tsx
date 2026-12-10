import { getTranslations } from 'next-intl/server';
import { BriefForm } from '@/components/BriefForm';
import { requireActor } from '@/lib/session';

export default async function NewBrief({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await requireActor(locale);
  const t = await getTranslations('studio');
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t('newBrief')}</h1>
      <BriefForm locale={locale} area="studio" orgId={actor.orgId} />
    </div>
  );
}
