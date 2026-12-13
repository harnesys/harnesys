import { afterEach, describe, expect, test } from 'bun:test';
import {
  DecisionEndpointError,
  DecisionStateUnsupportedError,
  DecisionUnsupportedError,
} from '../domain/decision.ts';
import type { ModelConcurrencyPort } from '../ports/model-concurrency.ts';
import type { ModelQuotaPort } from '../ports/model-quota.ts';
import type { ModelBinding } from '../ports/models.ts';
import { decisionModelFor, evaluateDecision } from './ai-decision-provider.ts';
import { InMemoryModelConcurrency } from './in-memory-model-concurrency.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function binding(overrides: Partial<ModelBinding> = {}): ModelBinding {
  return {
    name: 'openrouter',
    driver: 'openrouter',
    apiKey: 'test-key',
    enabled: true,
    model: { name: 'perplexity/pplx-decider-flash-v1.3:free', kind: 'decision' },
    ...overrides,
  } as ModelBinding;
}

function stubFetch(body: unknown): Array<{ url: string; init: RequestInit | undefined }> {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}

function wireBody(call: { init: RequestInit | undefined }): Record<string, unknown> {
  return JSON.parse(String(call.init?.body)) as Record<string, unknown>;
}

describe('evaluateDecision openrouter', () => {
  test('sends System One questions and normalizes answers with metadata', async () => {
    const calls = stubFetch({
      id: 'gen-dec-1',
      model: 'perplexity/pplx-decider-flash-v1.3:free',
      answers: {
        c1: { type: 'noul', noul: 0.82 },
        team: {
          type: 'choice',
          choice: 'billing',
          probabilities: { billing: 0.9, sales: 0.1 },
          confidence: 0.9,
        },
      },
      usage: { input_tokens: 120, output_tokens: 0, cost: 0.0004 },
    });
    const result = await evaluateDecision(binding(), {
      state: 'candidate one',
      questions: {
        c1: { type: 'boolean', instructions: 'Promote?' },
        team: {
          type: 'choice',
          instructions: 'Team?',
          criteria: { billing: 'Bills', sales: 'Deals' },
        },
      },
    });
    expect(calls[0]?.url).toBe('https://openrouter.ai/api/alpha/decisions');
    const body = wireBody(calls[0] as { init: RequestInit | undefined });
    expect(body.model).toBe('perplexity/pplx-decider-flash-v1.3:free');
    expect((body.questions as Record<string, unknown>).c1).toEqual({
      type: 'noul',
      instructions: 'Promote?',
    });
    expect(result.answers.c1).toEqual({ type: 'boolean', probability: 0.82 });
    expect(result.answers.team).toEqual({
      type: 'choice',
      choice: 'billing',
      probabilities: { billing: 0.9, sales: 0.1 },
    });
    expect(result.confidence.team).toBe(0.9);
    expect(result.usage).toEqual({
      inputTokens: 120,
      outputTokens: 0,
      totalTokens: 120,
      cost: 0.0004,
    });
  });

  test('derives the decisions base URL from a proxied apiUrl', async () => {
    const calls = stubFetch({ answers: { c1: { type: 'noul', noul: 0.5 } } });
    await evaluateDecision(binding({ apiUrl: 'https://proxy.example/v1' }), {
      state: 'x',
      questions: { c1: { type: 'boolean', instructions: 'Promote?' } },
    });
    expect(calls[0]?.url).toBe('https://proxy.example/alpha/decisions');
  });

  test('maps state parts to OpenRouter wire parts', async () => {
    const calls = stubFetch({ answers: { c1: { type: 'noul', noul: 0.5 } } });
    await evaluateDecision(binding(), {
      state: [
        { type: 'text', text: 'photo' },
        {
          type: 'file',
          mediaType: 'image/png',
          data: { type: 'data', data: new Uint8Array([1, 2, 3]) },
        },
      ],
      questions: { c1: { type: 'boolean', instructions: 'Ok?' } },
    });
    const body = wireBody(calls[0] as { init: RequestInit | undefined });
    expect(body.state).toEqual([
      { type: 'text', text: 'photo' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } },
    ]);
  });

  test('rejects non-image file state parts for openrouter', async () => {
    await expect(
      evaluateDecision(binding(), {
        state: [
          {
            type: 'file',
            mediaType: 'audio/mpeg',
            data: { type: 'data', data: new Uint8Array([1]) },
          },
        ],
        questions: { c1: { type: 'boolean', instructions: 'Ok?' } },
      }),
    ).rejects.toBeInstanceOf(DecisionStateUnsupportedError);
  });
});

describe('evaluateDecision quota', () => {
  test('admits one request and settles actual tokens', async () => {
    stubFetch({
      answers: { c1: { type: 'noul', noul: 0.5 } },
      usage: { input_tokens: 40, output_tokens: 0 },
    });
    const admitted: string[] = [];
    const settled: Array<{ key: string; tokens: number | undefined }> = [];
    const quota: ModelQuotaPort = {
      admit: async (key) => {
        admitted.push(key);
        return { granted: true, reservation: 'r1' };
      },
      settle: async (key, _reservation, tokens) => {
        settled.push({ key, tokens });
      },
    };
    const result = await evaluateDecision(
      binding({ model: { name: 'dec', kind: 'decision', rateLimits: { rpm: 60 } } }),
      { state: 'x', questions: { c1: { type: 'boolean', instructions: 'A?' } } },
      { gate: { quota, concurrency: new InMemoryModelConcurrency() } },
    );
    expect(admitted).toEqual(['openrouter:dec']);
    expect(settled).toEqual([{ key: 'openrouter:dec', tokens: 40 }]);
    expect(result.usage.totalTokens).toBe(40);
  });

  test('admits quota before concurrency and releases concurrency after the quota settles', async () => {
    stubFetch({
      answers: { c1: { type: 'noul', noul: 0.5 } },
      usage: { input_tokens: 10, output_tokens: 0 },
    });
    const events: string[] = [];
    const quota: ModelQuotaPort = {
      admit: async () => {
        events.push('quota:admit');
        return { granted: true, reservation: 'r1' };
      },
      settle: async (_key, _reservation, tokens) => {
        events.push(`quota:settle:${tokens ?? 'none'}`);
      },
    };
    const concurrency: ModelConcurrencyPort = {
      acquire: async () => {
        events.push('concurrency:acquire');
        return { kind: 'granted', leaseId: 'lease-1' };
      },
      release: async () => {
        events.push('concurrency:release');
      },
      snapshot: async () => ({ provider: new Map(), model: new Map() }),
      dispose: () => {},
    };
    await evaluateDecision(
      binding({
        model: { name: 'dec', kind: 'decision', rateLimits: { rpm: 60 }, maxConcurrent: 1 },
      }),
      { state: 'x', questions: { c1: { type: 'boolean', instructions: 'A?' } } },
      { gate: { quota, concurrency } },
    );
    expect(events).toEqual([
      'quota:admit',
      'concurrency:acquire',
      'quota:settle:10',
      'concurrency:release',
    ]);
  });

  test('releases the quota reservation before waiting for a blocked concurrency slot', async () => {
    stubFetch({
      answers: { c1: { type: 'noul', noul: 0.5 } },
      usage: { input_tokens: 10, output_tokens: 0 },
    });
    const events: string[] = [];
    const quota: ModelQuotaPort = {
      admit: async () => {
        events.push('quota:admit');
        return { granted: true, reservation: 'r1' };
      },
      settle: async (_key, _reservation, tokens) => {
        events.push(`quota:settle:${tokens ?? 'none'}`);
      },
    };
    let attempts = 0;
    const concurrency: ModelConcurrencyPort = {
      acquire: async () => {
        attempts += 1;
        events.push('concurrency:acquire');
        return attempts >= 2
          ? { kind: 'granted', leaseId: 'lease-1' }
          : { kind: 'blocked', blockedBy: 'model' };
      },
      release: async () => {
        events.push('concurrency:release');
      },
      snapshot: async () => ({ provider: new Map(), model: new Map() }),
      dispose: () => {},
    };
    await evaluateDecision(
      binding({
        model: { name: 'dec', kind: 'decision', rateLimits: { rpm: 60 }, maxConcurrent: 1 },
      }),
      { state: 'x', questions: { c1: { type: 'boolean', instructions: 'A?' } } },
      { gate: { quota, concurrency } },
    );
    expect(events).toEqual([
      'quota:admit',
      'concurrency:acquire',
      'quota:settle:none',
      'quota:admit',
      'concurrency:acquire',
      'quota:settle:10',
      'concurrency:release',
    ]);
  });

  test('settles zero tokens when the provider call fails', async () => {
    globalThis.fetch = Object.assign(async () => new Response('boom', { status: 500 }), {
      preconnect: () => {},
    });
    const settled: Array<number | undefined> = [];
    const quota: ModelQuotaPort = {
      admit: async () => ({ granted: true, reservation: 'r1' }),
      settle: async (_key, _reservation, tokens) => {
        settled.push(tokens);
      },
    };
    await expect(
      evaluateDecision(
        binding({ model: { name: 'dec', kind: 'decision', rateLimits: { rpm: 60 } } }),
        { state: 'x', questions: { c1: { type: 'boolean', instructions: 'A?' } } },
        { gate: { quota, concurrency: new InMemoryModelConcurrency() }, maxRetries: 0 },
      ),
    ).rejects.toBeDefined();
    expect(settled).toEqual([0]);
  });
});

describe('evaluateDecision typesafe drivers', () => {
  test('posts to the systemone endpoint and reads typesafe metadata', async () => {
    const calls = stubFetch({
      model: 'decision-model',
      answers: {
        c1: { type: 'noul', noul: 0.73 },
        urgency: {
          type: 'score',
          score: 1.4,
          probabilities: { '0': 0.1, '1': 0.4, '2': 0.5 },
          confidence: 0.8,
          legend: { '0': 'low', '1': 'mid', '2': 'high' },
        },
      },
      usage: { input_tokens: 90 },
    });
    const result = await evaluateDecision(
      binding({
        name: 'qwen',
        driver: 'qwen',
        apiUrl: 'https://ws.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1',
        model: { name: 'decision-model', kind: 'decision' },
      }),
      {
        state: 'ticket',
        questions: {
          c1: { type: 'boolean', instructions: 'Promote?' },
          urgency: { type: 'score', instructions: 'Urgency?', criteria: ['low', 'mid', 'high'] },
        },
      },
    );
    expect(calls[0]?.url).toBe(
      'https://ws.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/systemone',
    );
    const body = wireBody(calls[0] as { init: RequestInit | undefined });
    expect((body.questions as Record<string, unknown>).c1).toEqual({
      type: 'noul',
      instructions: 'Promote?',
    });
    expect(result.answers.c1).toEqual({ type: 'boolean', probability: 0.73 });
    expect(result.answers.urgency).toEqual({
      type: 'score',
      score: 1.4,
      probabilities: { '0': 0.1, '1': 0.4, '2': 0.5 },
    });
    expect(result.confidence.urgency).toBe(0.8);
    expect(result.legend.urgency).toEqual({ '0': 'low', '1': 'mid', '2': 'high' });
    expect(result.modelId).toBe('decision-model');
  });

  test('requires the workspace apiUrl for bailian drivers', async () => {
    await expect(
      evaluateDecision(
        binding({
          name: 'qwen',
          driver: 'qwen',
          model: { name: 'decision-model', kind: 'decision' },
        }),
        { state: 'x', questions: { c1: { type: 'boolean', instructions: 'A?' } } },
      ),
    ).rejects.toBeInstanceOf(DecisionEndpointError);
  });
});

describe('decisionModelFor', () => {
  test('rejects drivers without a decision mechanism', () => {
    expect(() => decisionModelFor(binding({ name: 'groq', driver: 'groq' }))).toThrow(
      DecisionUnsupportedError,
    );
  });
});
