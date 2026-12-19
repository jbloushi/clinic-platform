import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Catalog } from './parser';

const catalog: Catalog = {
  branches: [{ slug: 'hawally', nameEn: 'Hawally', nameAr: 'حولي' }],
  departments: [{ slug: 'gastroenterology', nameEn: 'Gastro', nameAr: 'هضمي' }],
  doctors: [{ id: 'd-omar', firstName: 'Omar', lastName: 'Haddad' }],
};

const requests: { url: string; body: any; auth: string | null }[] = [];

function stubLlm(content: string, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: any) => {
      requests.push({ url, body: JSON.parse(init.body), auth: new Headers(init.headers).get('authorization') });
      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status, headers: { 'content-type': 'application/json' } });
    }),
  );
}

async function load() {
  vi.resetModules();
  vi.stubEnv('LLM_BASE_URL', 'https://pulse.example/openai/v1/');
  vi.stubEnv('LLM_API_KEY', 'sk-user-test');
  vi.stubEnv('LLM_MODEL', 'qwen-test');
  return import('./llm-parser');
}

beforeEach(() => {
  requests.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('PulseAI client (OpenAI-compatible)', () => {
  it('calls /chat/completions with the key, model, think:false and the catalogue in the prompt', async () => {
    stubLlm('Sure! ```json\n{"intent":"book","doctor":"d-omar","date_from":"2026-12-22","time_of_day":"morning"}\n```');
    const { llmParse } = await load();
    const out = await llmParse('عندي موعد المنظار وأبي أعيده عند عمر الثلاثاء الصبح', { catalog, today: '2026-12-20', expecting: undefined });

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://pulse.example/openai/v1/chat/completions');
    expect(requests[0].auth).toBe('Bearer sk-user-test');
    expect(requests[0].body).toMatchObject({ model: 'qwen-test', think: false, stream: false, temperature: 0 });
    const system = requests[0].body.messages[0].content as string;
    expect(system).toContain('d-omar = Dr Omar Haddad');
    expect(system).toContain('Today is Sunday 2026-12-20');
    expect(out).toMatchObject({ intent: 'book', doctor: 'd-omar', dateFrom: '2026-12-22', timeOfDay: 'morning' });
  });

  it('survives <think> blocks and strips invented values', async () => {
    stubLlm('<think>hmm</think>{"intent":"book","doctor":"dr-fake","date_from":"2020-01-01"}');
    const { llmParse } = await load();
    const out = await llmParse('book me with someone', { catalog, today: '2026-12-20' });
    expect(out).toEqual({ source: 'llm', intent: 'book' });
  });

  it('returns null (rules only) when the gateway errors, times out or answers nonsense', async () => {
    stubLlm('quota exceeded', 429);
    const { llmParse } = await load();
    expect(await llmParse('hello there friend', { catalog, today: '2026-12-20' })).toBeNull();
    stubLlm('I cannot help with that');
    expect(await llmParse('hello there friend', { catalog, today: '2026-12-20' })).toBeNull();
  });

  it('does not call the model at all when it is not configured', async () => {
    vi.resetModules();
    vi.stubEnv('LLM_API_KEY', '');
    stubLlm('{}');
    const { llmParse } = await import('./llm-parser');
    expect(await llmParse('hello there friend', { catalog, today: '2026-12-20' })).toBeNull();
    expect(requests).toHaveLength(0);
  });
});
