import { requireBiz } from './guard';

/** Business pages; navigation lives in the sidebar. */
export default async function BizLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  await requireBiz(locale);
  return <div className="space-y-4">{children}</div>;
}
