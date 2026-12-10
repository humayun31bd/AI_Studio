import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { areasFor } from '@ams/domain';

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const s = await auth();
  if (!s?.user) redirect(`/${locale}/login`);
  const areas = areasFor({ id: s.user.id, orgId: s.user.orgId, roles: s.user.roles });
  redirect(`/${locale}/${areas[0] ?? 'forbidden'}`);
}
