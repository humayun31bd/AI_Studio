import Link from 'next/link';
import { prisma } from '@ams/db';
import { roundKindFor } from '@ams/domain';
import type { SessionActor } from '@/lib/session';
import { jobState } from '@/lib/review';

/** Entry card on the job page: files count and whether the actor has something to review. */
export async function ReviewLink({ locale, area, jobId, actor }: { locale: string; area: 'studio' | 'portal'; jobId: string; actor: SessionActor }) {
  const job = await prisma.job.findFirst({ where: { id: jobId, orgId: actor.orgId, ...(actor.clientId ? { clientId: actor.clientId } : {}) } });
  if (!job) return null;
  const files = await prisma.asset.count({ where: { orgId: actor.orgId, jobId } });
  const kind = roundKindFor(jobState(job));
  if (area === 'portal' && kind !== 'client' && !files) return null;
  const bn = locale === 'bn';
  const waiting = (area === 'portal' && kind === 'client') || (area === 'studio' && !!kind);
  return (
    <Link href={`/${locale}/${area}/jobs/${jobId}/review`} className={`card flex flex-wrap items-center gap-2 hover:ring-2 hover:ring-teal-600 ${waiting ? 'border-blue-300 bg-blue-50' : ''}`}>
      <b>🎬 {bn ? 'ফাইল ও রিভিউ' : 'Files and review'}</b>
      <span className="badge">{files} {bn ? 'ফাইল' : 'files'}</span>
      {waiting && <span className="badge bg-blue-200 text-blue-900">{area === 'portal' ? (bn ? 'আপনার অনুমোদনের অপেক্ষায়' : 'Waiting for your approval') : bn ? `রিভিউ চলছে (${kind})` : `In review (${kind})`}</span>}
      {area === 'studio' && <span className="ml-auto text-xs text-slate-500">{bn ? 'আপলোড, ফ্রেম মন্তব্য, তুলনা, ডেলিভারি লিংক' : 'Upload, frame comments, compare, delivery links'}</span>}
    </Link>
  );
}
