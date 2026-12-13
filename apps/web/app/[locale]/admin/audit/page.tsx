import { prisma } from '@ams/db';
import { DataGrid, type GridRow } from '@/components/DataGrid';
import { requireAdmin } from '../guard';

export default async function AuditPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireAdmin(locale);
  const bn = locale === 'bn';
  const T = (en: string, b: string) => (bn ? b : en);
  const logs = await prisma.auditLog.findMany({ where: { orgId: a.orgId }, orderBy: { createdAt: 'desc' }, take: 1000 });
  const ids = [...new Set(logs.map((r) => r.actorId).filter((x): x is string => !!x))];
  const actors = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const who = (id: string | null) => actors.find((u) => u.id === id)?.name ?? (id ? id.slice(0, 8) : 'system');
  const rows: GridRow[] = logs.map((r) => ({
    id: r.id,
    values: { when: r.createdAt.toISOString(), who: who(r.actorId), entity: r.entity, action: r.action, id: r.entityId.slice(0, 8), ip: r.ip },
    cells: { when: <span className="whitespace-nowrap">{r.createdAt.toLocaleString(bn ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' })}</span>, action: <span className="font-medium">{r.action}</span> },
  }));
  return (
    <DataGrid
      title={T('Audit log', 'অডিট লগ')}
      bn={bn}
      exportName="audit-log"
      toolbar={<span className="text-xs text-slate-500">{T('latest 1000', 'সর্বশেষ ১০০০')}</span>}
      columns={[
        { key: 'when', label: T('When', 'সময়') },
        { key: 'who', label: T('Who', 'কে'), filter: true },
        { key: 'entity', label: T('Item', 'বিষয়'), filter: true },
        { key: 'action', label: T('Action', 'কাজ'), filter: true },
        { key: 'id', label: 'ID', hideSm: true },
        { key: 'ip', label: 'IP', hideSm: true },
      ]}
      rows={rows}
      defaultSort={{ key: 'when', dir: 'desc' }}
      pageSize={50}
    />
  );
}
