/**
 * Prompt 3 acceptance check against the real DB + Redis queue, with a mock LLM:
 * client submits a Bangla brief -> AI questions appear in Bangla -> answered -> quote built
 * -> client e-accepts -> job in stage=assignment, tasks + milestones exist, ai_runs shows cost.
 * Run: pnpm --filter @ams/web e2e:stage1
 */
import { prisma } from '@ams/db';
import { MockProvider, runAgent } from '@ams/ai';
import * as svc from '../lib/services';

const ORG = '00000000-0000-4000-8000-000000000001';
const CLIENT_USER = { id: '00000000-0000-4000-8000-000000000410', orgId: ORG, roles: ['client' as const], clientId: '00000000-0000-4000-8000-000000000200', ip: '10.0.0.5' };
const AM = { id: '00000000-0000-4000-8000-000000000401', orgId: ORG, roles: ['account_manager' as const], ip: '10.0.0.6' };

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function main() {
  const { brief, job } = await svc.createBrief(CLIENT_USER, {
    clientId: CLIENT_USER.clientId,
    brandId: '00000000-0000-4000-8000-000000000210',
    title: 'ঈদ ক্যাম্পেইন: সবুজ চা',
    jobType: 'reel',
    objective: 'sales',
    languages: ['bn'],
    channels: ['facebook', 'instagram'],
    keyMessage: 'ঈদে পরিবারের সাথে সবুজ চা',
    budget: '50000',
    deadline: new Date(Date.now() + 20 * 86_400_000).toISOString(),
    deliverables: [{ kind: 'reel', format: '9:16', qty: 4, durationS: 45 }],
  });
  assert(job.code.startsWith('MS-'), `job code ${job.code}`);
  await svc.jobTransition(CLIENT_USER, job.id, 'submit');

  // Clarify: enqueue path (202) + run the agent here with a mock provider (worker equivalent).
  const runId = await svc.requestClarify(AM, brief.id);
  const mock = new MockProvider(() =>
    JSON.stringify({
      missing_fields: [],
      questions: [{ id: 'q1', text: { bn: 'রিলগুলোতে কি দাম দেখাতে হবে?' } }],
      conflicts: [],
      deliverables: [{ kind: 'post', format: 'carousel', qty: 2, reason: 'ঈদ শুভেচ্ছা' }],
      effort_hours: 18,
    }),
  );
  const { output } = await runAgent('brief_clarifier', { languages: 'bn', brief: { title: brief.title }, brandKit: {} }, { db: prisma, orgId: ORG, runId, provider: mock, entity: 'brief', entityId: brief.id });
  await prisma.brief.update({ where: { id: brief.id }, data: { aiQuestions: { ...output, questions: output.questions.map((q) => ({ ...q, answered: false, waived: false })) } as object } });
  assert(/[\u0980-\u09FF]/.test(output.questions[0]!.text.bn ?? ''), 'AI question is in Bangla');

  // Gate blocks quote while a question is open.
  // requestClarify moved the job to brief.clarifying; AM marks it clarified (back to submitted).
  let blocked = false;
  await svc.jobTransition(AM, job.id, 'brief.clarified');
  try {
    await svc.buildQuote(AM, brief.id);
  } catch {
    blocked = true;
  }
  assert(blocked, 'quote blocked while AI question is unanswered');

  await svc.resolveQuestion(CLIENT_USER, brief.id, 'q1', 'answer', 'হ্যাঁ, ৳১৫০');
  await svc.acceptSuggestedDeliverable(AM, brief.id, { kind: 'post', format: 'carousel', qty: 2 });
  const quote = await svc.buildQuote(AM, brief.id);
  assert(quote.total.toString() === '33350', `quote total 4x6000 + 2x2500 + 15% VAT = ${quote.total}`);

  await svc.acceptQuote(CLIENT_USER, quote.id, 'Sobuj Client');
  const after = await prisma.job.findUniqueOrThrow({ where: { id: job.id }, include: { tasks: { include: { assignments: true } }, milestones: true } });
  assert(after.stage === 'assignment' && after.status === 'planning', `job is ${after.stage}.${after.status}`);
  assert(after.tasks.length === 2 && after.tasks.every((t) => t.assignments.length > 0), 'tasks with role slots created');
  assert(after.milestones.length === 4, 'milestones back-scheduled');

  const run = await prisma.aiRun.findUniqueOrThrow({ where: { id: runId } });
  assert(run.status === 'succeeded' && Number(run.costUsd) > 0, `ai_runs cost recorded: $${run.costUsd}`);
  const audits = await prisma.auditLog.count({ where: { entityId: job.id } });
  const outbox = await prisma.outboxEvent.count({ where: { entityId: job.id } });
  assert(audits >= 4 && outbox >= 4, `audit rows ${audits}, outbox events ${outbox}`);

  // Client may not fire staff-only transitions.
  let forbidden = false;
  try {
    await svc.jobTransition(CLIENT_USER, job.id, 'cancel');
  } catch {
    forbidden = true;
  }
  assert(forbidden, 'client cannot cancel a job');
  console.log('STAGE 1 E2E PASSED');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit();
  });
