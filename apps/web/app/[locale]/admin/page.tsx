import { prisma } from '@ams/db';
import { requireAdmin } from './guard';

export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const a = await requireAdmin(locale);
  const o = { orgId: a.orgId };
  const [users, clients, briefs, jobs, tasks, ai] = await Promise.all([
    prisma.user.count({ where: { ...o, deletedAt: null } }),
    prisma.client.count({ where: { ...o, deletedAt: null } }),
    prisma.brief.count({ where: o }),
    prisma.job.count({ where: o }),
    prisma.task.count({ where: o }),
    prisma.aiRun.count({ where: o }),
  ]);
  const env = [
    ['OpenRouter (AI)', !!process.env.OPENROUTER_API_KEY],
    ['S3 / R2 storage', !!process.env.S3_ENDPOINT && !!process.env.S3_ACCESS_KEY],
    ['ElevenLabs (voice)', !!process.env.ELEVENLABS_API_KEY],
    ['fal (image/video)', !!process.env.FAL_KEY],
    ['Google login', !!process.env.AUTH_GOOGLE_ID],
    ['Token encryption key', !!process.env.TOKEN_ENC_KEY],
  ] as const;
  const stats = [['Users', users], ['Clients', clients], ['Briefs', briefs], ['Jobs', jobs], ['Tasks', tasks], ['AI runs', ai]] as const;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{locale === 'bn' ? 'অ্যাডমিন প্যানেল' : 'Admin panel'}</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {stats.map(([k, v]) => (
          <div key={k} className="card"><div className="text-sm text-slate-500">{k}</div><div className="text-2xl font-semibold">{v}</div></div>
        ))}
      </div>
      <section className="card">
        <h2 className="mb-2 font-semibold">{locale === 'bn' ? 'ইন্টিগ্রেশন' : 'Integrations'}</h2>
        <ul className="grid gap-1 md:grid-cols-2">
          {env.map(([k, ok]) => (
            <li key={k} className="flex items-center gap-2 text-sm">
              <span className={`badge ${ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{ok ? 'configured' : 'missing'}</span>{k}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
