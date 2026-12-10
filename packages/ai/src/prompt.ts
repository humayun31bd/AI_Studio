import { zodToJsonSchema } from 'zod-to-json-schema';
import type { AgentDef } from './agents';
import type { ChatMessage } from './provider';

/** Escape anything that could close a <data> block so user content cannot break out. */
export function escapeData(v: unknown): string {
  const s = typeof v === 'string' ? v : JSON.stringify(v, null, 1);
  return s.replace(/<\/?data/gi, (m) => m.replace('<', '&lt;'));
}

export function renderTemplate(tpl: string, vars: Record<string, unknown>): string {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => escapeData(vars[k] ?? ''));
}

export function buildMessages(agent: Pick<AgentDef, 'system' | 'userTemplate' | 'output'>, vars: Record<string, unknown>): ChatMessage[] {
  const schema = JSON.stringify(zodToJsonSchema(agent.output, { target: 'openAi' }));
  return [
    { role: 'system', content: `${agent.system}\n\nOutput JSON schema:\n${schema}` },
    { role: 'user', content: renderTemplate(agent.userTemplate, vars) },
  ];
}

/** Pull the first JSON object out of a model response (handles ```json fences). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const raw = fenced ? fenced[1]! : text;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('No JSON object in model output');
  return JSON.parse(raw.slice(start, end + 1));
}
