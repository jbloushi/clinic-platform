import { env } from './env';

/**
 * Minimal OpenAI-compatible chat client — PulseAI (the clinic's own Ollama
 * gateway, `<host>/openai/v1`) today, any compatible server later. Used only
 * to *read* patient messages; it never decides or performs a booking.
 */

export function isLlmConfigured(): boolean {
  return Boolean(env.LLM_BASE_URL && env.LLM_API_KEY && env.LLM_MODEL);
}

export class LlmError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export async function chatCompletion(messages: ChatMessage[], opts: { timeoutMs?: number; maxTokens?: number } = {}): Promise<string> {
  const res = await fetch(`${env.LLM_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.LLM_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.LLM_MODEL,
      messages,
      temperature: 0,
      max_tokens: opts.maxTokens ?? 500,
      stream: false,
      // Thinking models answer far faster, and just as well for extraction, without it.
      think: false,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
  });
  if (!res.ok) throw new LlmError(res.status, `LLM ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? '';
  return content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

/** First JSON object in a model reply (models wrap it in prose or code fences). */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}
