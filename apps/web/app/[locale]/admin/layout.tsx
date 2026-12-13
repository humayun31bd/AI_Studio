import { requireAdmin } from './guard';

/** Admin pages; navigation lives in the sidebar. */
export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireAdmin(locale);
  return <div className="space-y-4">{children}</div>;
}
