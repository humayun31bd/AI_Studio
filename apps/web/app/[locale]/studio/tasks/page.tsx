import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@ams/db';
import { TASK_STATES } from '@ams/domain';
import { requireActor } from '@/lib/session';

export const dynamic = 'force-dynamic';

const OPEN = ['assigned', 'accepted', 'in_progress', 'submitted', 'rework'];

/** Task kanban (all jobs or ?job=<id>) + weekly capacity per person. */
export default async function TaskBoard({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ job?: string }> }) {
  const { locale } = await params;
  const { job: jobId } = await searchParams;
  const actor = await requireActor(locale);
  const t = await getTranslations();
  const [jobs, tasks, users] = await Promise.all([
    prisma.job.findMany({ where: { orgId: actor.orgId, tasks: { some: {} } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.task.findMany({
      where: { orgId: actor.orgId, ...(jobId ? { jobId } : {}) },
      include: { assignments: true },
      orderBy: { dueAt: 'asc' },
      take: 500,
    }),
    prisma.user.findMany({ where: { orgId: actor.orgId, deletedAt: null, clientId: null, authorId: null }, orderBy: { name: 'asc' } }),
  ]);
  const jobCode = (id: string | null) => jobs.find((j) => j.id === id)?.code ?? '';
  const name = (id: string | null) => users.find((u) => u.id === id)?.name ?? '';
  const L = locale === 'bn' ? 'bn-BD' : 'en-GB';

  // Capacity: open tasks' estimated hours (default 4h) per person holding a slot.
  const load = new Map<string, number>();
  for (const task of tasks.filter((x) => OPEN.includes(x.status))) {
    for (const a of task.assignments) if (a.userId && a.status !== 'declined') load.set(a.userId, (load.get(a.userId) ?? 0) + Number(task.estHours ?? 4));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{t('board.title')}</h1>
        <form className="flex gap-2">
          <select aria-label={t('board.allJobs')} className="input" name="job" defaultValue={jobId ?? ''}>
            <option value="">{t('board.allJobs')}</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.code} · {j.title}</option>)}
          </select>
          <button className="btn-ghost">OK</button>
        </form>
      </div>

      {tasks.length === 0 ? (
        <p className="card text-slate-500">{t('common.empty')}</p>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {TASK_STATES.map((s) => {
            const col = tasks.filter((x) => x.status === s);
            return (
              <section key={s} className="w-56 shrink-0 rounded-xl bg-slate-100 p-2" aria-label={s}>
                <h2 className="mb-2 text-sm font-semibold">{s} <span className="text-slate-500">({col.length})</span></h2>
                <ul className="space-y-2">
                  {col.map((x) => {
                    const owner = x.assignments.find((a) => a.status === 'accepted')?.userId ?? x.assignments.find((a) => a.userId)?.userId ?? null;
                    const overdue = x.dueAt && x.dueAt < new Date() && !['verified', 'closed', 'rejected'].includes(x.status);
                    return (
                      <li key={x.id}>
                        <Link href={`/${locale}/studio/jobs/${x.jobId}`} className="block rounded-lg bg-white p-2 text-sm shadow-sm hover:ring-2 hover:ring-teal-600">
                          <span className="block font-semibold">{x.title}</span>
                          <span className="block text-xs text-slate-500">{jobCode(x.jobId)} {owner ? `· ${name(owner)}` : ''}</span>
                          {x.dueAt && <span className={`text-xs ${overdue ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{x.dueAt.toLocaleDateString(L)}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <section className="card" aria-labelledby="cap">
        <h2 id="cap" className="mb-2 font-semibold">{t('board.capacity')}</h2>
        <ul className="space-y-2 text-sm">
          {users.map((u) => {
            const h = load.get(u.id) ?? 0;
            const pct = Math.min(100, Math.round((h / Math.max(1, u.weeklyHours)) * 100));
            return (
              <li key={u.id} className="grid grid-cols-[10rem_1fr_6rem] items-center gap-2">
                <span className="truncate">{u.name}</span>
                <div className="h-3 rounded bg-slate-200" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={u.name}>
                  <div className={`h-3 rounded ${pct >= 100 ? 'bg-red-600' : pct >= 80 ? 'bg-amber-500' : 'bg-teal-600'}`} style={{ width: `${pct}%` }} />
                </div>
                <span className="text-right tabular-nums">{h} {t('board.hoursOf')} {u.weeklyHours}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
