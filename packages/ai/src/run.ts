import type { PrismaClient } from '@ams/db';
import { AGENTS, type AgentKey, type AgentOutput } from './agents';
import { buildMessages, extractJson } from './prompt';
import { defaultProvider, modelForTier, type LlmProvider } from './provider';

export interface RunCtx {
  db: PrismaClient;
  orgId: string;
  entity?: string;
  entityId?: string;
  provider?: LlmProvider;
  /** Existing ai_runs row (created by the API when enqueuing). */
  runId?: string;
}

export class BudgetExceededError extends Error {}

/** Month-to-date AI spend for an org in USD. */
export async function monthSpendUsd(db: PrismaClient, orgId: string, now = new Date()): Promise<number> {
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const agg = await db.aiRun.aggregate({ where: { orgId, createdAt: { gte: from } }, _sum: { costUsd: true } });
  return Number(agg._sum.costUsd ?? 0);
}

export async function budgetStatus(db: PrismaClient, orgId: string) {
  const org = await db.org.findUniqueOrThrow({ where: { id: orgId } });
  const cap = Number(org.aiBudgetUsd);
  const spent = await monthSpendUsd(db, orgId);
  return { cap, spent, pct: cap > 0 ? spent / cap : 1, alert: spent >= cap * 0.8, blocked: spent >= cap };
}

/**
 * Run an agent: resolve active prompt (DB registry, falling back to code defaults), call the model,
 * validate JSON with Zod (one repair retry), log ai_runs with tokens/cost/latency, enforce budget.
 * The output is a DRAFT; callers must never publish/send/assign/invoice it without a human action.
 */
export async function runAgent<K extends AgentKey>(key: K, input: Record<string, unknown>, ctx: RunCtx): Promise<{ runId: string; output: AgentOutput<K> }> {
  const def = AGENTS[key];
  const tpl = await ctx.db.promptTemplate.findFirst({ where: { orgId: ctx.orgId, key, active: true }, orderBy: { version: 'desc' } });
  const agent = { ...def, system: tpl?.system ?? def.system, userTemplate: tpl?.userTemplate ?? def.userTemplate };
  const model = modelForTier(tpl?.model ?? def.tier);
  const provider = ctx.provider ?? defaultProvider();

  const run = ctx.runId
    ? await ctx.db.aiRun.update({ where: { id: ctx.runId }, data: { status: 'running', model } })
    : await ctx.db.aiRun.create({
        data: { orgId: ctx.orgId, agent: key, promptKey: key, promptVersion: tpl?.version ?? 0, model, entity: ctx.entity, entityId: ctx.entityId, status: 'running', input: input as object },
      });

  const budget = await budgetStatus(ctx.db, ctx.orgId);
  if (budget.blocked) {
    await ctx.db.aiRun.update({ where: { id: run.id }, data: { status: 'blocked_budget', error: 'monthly AI budget reached' } });
    throw new BudgetExceededError(`AI budget reached (${budget.spent.toFixed(2)}/${budget.cap} USD)`);
  }

  const t0 = Date.now();
  const messages = buildMessages(agent, input);
  let inTok = 0;
  let outTok = 0;
  let cost = 0;
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await provider.complete(model, messages, { json: true });
    inTok += r.inputTokens;
    outTok += r.outputTokens;
    cost += r.costUsd;
    try {
      const parsed = def.output.parse(extractJson(r.text)) as AgentOutput<K>;
      await ctx.db.aiRun.update({
        where: { id: run.id },
        data: { status: 'succeeded', inputTokens: inTok, outputTokens: outTok, costUsd: cost.toFixed(6), latencyMs: Date.now() - t0, output: parsed as object, model: r.model },
      });
      return { runId: run.id, output: parsed };
    } catch (e) {
      lastErr = (e as Error).message;
      messages.push({ role: 'assistant', content: r.text });
      messages.push({ role: 'user', content: `Your output failed validation: ${lastErr.slice(0, 800)}. Return corrected JSON only.` });
    }
  }
  await ctx.db.aiRun.update({
    where: { id: run.id },
    data: { status: 'failed', error: lastErr, inputTokens: inTok, outputTokens: outTok, costUsd: cost.toFixed(6), latencyMs: Date.now() - t0 },
  });
  throw new Error(`Agent ${key} output invalid after repair: ${lastErr}`);
}
