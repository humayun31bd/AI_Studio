import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { navAreas } from '@/lib/areas';

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const s = await auth();
  if (!s?.user) redirect(`/${locale}/login`);
  const areas = navAreas({ id: s.user.id, orgId: s.user.orgId, roles: s.user.roles });
  redirect(`/${locale}/${areas[0] ?? 'forbidden'}`);
}
