import type { Tier } from './agents';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface LlmProvider {
  name: string;
  complete(model: string, messages: ChatMessage[], opts?: { json?: boolean }): Promise<CompletionResult>;
}

export function modelForTier(tier: Tier | string): string {
  const map: Record<string, string | undefined> = {
    small: process.env.AI_MODEL_SMALL ?? 'google/gemini-2.5-flash',
    mid: process.env.AI_MODEL_MID ?? 'anthropic/claude-sonnet-4.5',
    large: process.env.AI_MODEL_LARGE ?? 'anthropic/claude-opus-4.1',
  };
  return map[tier] ?? tier;
}

/** OpenRouter chat completions. Cost uses OpenRouter's usage accounting when returned. */
export class OpenRouterProvider implements LlmProvider {
  name = 'openrouter';
  constructor(private apiKey = process.env.OPENROUTER_API_KEY ?? '') {}

  async complete(model: string, messages: ChatMessage[], opts?: { json?: boolean }): Promise<CompletionResult> {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'AI Media Studio' },
      body: JSON.stringify({
        model,
        messages,
        response_format: opts?.json ? { type: 'json_object' } : undefined,
        usage: { include: true },
      }),
    });
    if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${await res.text()}`);
    const j = (await res.json()) as {
      model: string;
      choices: { message: { content: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    return {
      text: j.choices[0]?.message.content ?? '',
      model: j.model ?? model,
      inputTokens: j.usage?.prompt_tokens ?? 0,
      outputTokens: j.usage?.completion_tokens ?? 0,
      costUsd: j.usage?.cost ?? 0,
    };
  }
}

/** Deterministic mock used in tests and when no API key is configured. */
export class MockProvider implements LlmProvider {
  name = 'mock';
  constructor(private responder: (messages: ChatMessage[]) => string) {}
  async complete(model: string, messages: ChatMessage[]): Promise<CompletionResult> {
    const text = this.responder(messages);
    const inputTokens = Math.ceil(messages.map((m) => m.content).join('').length / 4);
    const outputTokens = Math.ceil(text.length / 4);
    return { text, model: `mock:${model}`, inputTokens, outputTokens, costUsd: (inputTokens + outputTokens) * 1e-6 };
  }
}

export function defaultProvider(): LlmProvider {
  if (process.env.OPENROUTER_API_KEY) return new OpenRouterProvider();
  return new MockProvider(() => {
    throw new Error('OPENROUTER_API_KEY not set: configure it or inject a MockProvider');
  });
}
