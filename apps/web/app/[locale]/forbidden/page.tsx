import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

export default async function Forbidden({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations('forbidden');
  return (
    <section className="card">
      <h1 className="text-xl font-semibold">{t('title')}</h1>
      <p className="my-2">{t('body')}</p>
      <Link className="btn-ghost" href={`/${locale}`}>{t('home')}</Link>
    </section>
  );
}
