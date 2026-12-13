import os from 'node:os';
import { statfs, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@ams/db';
import { uploadRoot } from './storage';

export type Level = 'ok' | 'warn' | 'critical';
export const level = (pct: number): Level => (pct >= 90 ? 'critical' : pct >= 75 ? 'warn' : 'ok');

/** CPU usage over a short sample window (loadavg is always 0 on Windows). */
async function cpuPercent(ms = 250) {
  const snap = () => os.cpus().reduce((a, c) => {
    const t = c.times;
    a.idle += t.idle;
    a.total += t.user + t.nice + t.sys + t.idle + t.irq;
    return a;
  }, { idle: 0, total: 0 });
  const a = snap();
  await new Promise((r) => setTimeout(r, ms));
  const b = snap();
  const total = b.total - a.total;
  return total > 0 ? Math.round((1 - (b.idle - a.idle) / total) * 1000) / 10 : 0;
}

/** Size of the upload folder, capped walk so a huge tree never blocks the page. */
async function dirSize(dir: string, budget = { files: 50_000 }): Promise<{ bytes: number; files: number; partial: boolean }> {
  let bytes = 0, files = 0, partial = false;
  const walk = async (d: string) => {
    let entries;
    try { entries = await readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files >= budget.files) { partial = true; return; }
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) { files++; try { bytes += (await stat(p)).size; } catch { /* gone */ } }
    }
  };
  await walk(dir);
  return { bytes, files, partial };
}

async function disk(p: string) {
  try {
    const s = await statfs(p);
    const total = s.blocks * s.bsize, free = s.bavail * s.bsize;
    return { total, free, used: total - free, pct: total ? Math.round(((total - free) / total) * 1000) / 10 : 0 };
  } catch {
    return null;
  }
}

export async function serverStatus() {
  const root = uploadRoot();
  const [cpu, uploadsDisk, uploads, dbSize, queue, lastDone, stuck] = await Promise.all([
    cpuPercent(),
    disk(root).then((d) => d ?? disk(path.parse(root).root)),
    dirSize(root),
    prisma.$queryRaw<{ size: bigint }[]>`SELECT pg_database_size(current_database()) AS size`.then((r) => Number(r[0]?.size ?? 0)).catch(() => null),
    prisma.queueJob.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.queueJob.findFirst({ where: { status: 'done' }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    prisma.queueJob.count({ where: { status: 'running', lockedAt: { lt: new Date(Date.now() - 15 * 60_000) } } }),
  ]);
  const memTotal = os.totalmem(), memFree = os.freemem();
  const q = Object.fromEntries(queue.map((g) => [g.status, g._count._all])) as Record<string, number>;
  const workerAgeMin = lastDone ? Math.round((Date.now() - lastDone.updatedAt.getTime()) / 60_000) : null;
  return {
    host: { name: os.hostname(), platform: `${os.type()} ${os.release()} (${os.arch()})`, node: process.version, uptimeS: os.uptime(), appUptimeS: Math.round(process.uptime()) },
    cpu: { pct: cpu, cores: os.cpus().length, model: os.cpus()[0]?.model ?? '', load: os.loadavg() },
    memory: { total: memTotal, used: memTotal - memFree, pct: Math.round(((memTotal - memFree) / memTotal) * 1000) / 10, appRss: process.memoryUsage().rss },
    disk: uploadsDisk,
    uploads: { path: root, ...uploads },
    db: { bytes: dbSize },
    queue: { queued: q.queued ?? 0, running: q.running ?? 0, failed: q.failed ?? 0, done: q.done ?? 0, stuck, workerLastDoneMin: workerAgeMin },
  };
}

export const fmtBytes = (n: number | null | undefined) => {
  if (n == null) return '-';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i ? 1 : 0)} ${u[i]}`;
};

export const fmtDuration = (s: number) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
