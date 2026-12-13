import { prisma } from '@ams/db';
import { requireAdmin } from '../guard';

export default async function AuditPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireAdmin(locale);
  const bn = locale === 'bn';
  const rows = await prisma.auditLog.findMany({ where: { orgId: a.orgId }, orderBy: { createdAt: 'desc' }, take: 200 });
  const ids = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
  const actors = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const who = (id: string | null) => actors.find((u) => u.id === id)?.name ?? (id ? id.slice(0, 8) : 'system');
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{bn ? 'অডিট লগ' : 'Audit log'}</h1>
      {rows.length === 0 ? <p className="card text-slate-500">{bn ? 'কোনো এন্ট্রি নেই' : 'No entries yet'}</p> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500"><th className="p-2">{bn ? 'সময়' : 'When'}</th><th className="p-2">{bn ? 'কে' : 'Who'}</th><th className="p-2">{bn ? 'কী' : 'What'}</th><th className="p-2">IP</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-200">
                <td className="whitespace-nowrap p-2">{r.createdAt.toLocaleString(bn ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka' })}</td>
                <td className="p-2">{who(r.actorId)}</td>
                <td className="p-2"><span className="font-medium">{r.entity}.{r.action}</span> <span className="text-slate-500">{r.entityId.slice(0, 8)}</span></td>
                <td className="p-2 text-slate-500">{r.ip ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
