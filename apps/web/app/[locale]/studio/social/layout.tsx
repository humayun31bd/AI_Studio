import { requireActor } from '@/lib/session';

/** Social pages; navigation lives in the sidebar. */
export default async function SocialLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireActor(locale);
  return <div className="space-y-4">{children}</div>;
}
