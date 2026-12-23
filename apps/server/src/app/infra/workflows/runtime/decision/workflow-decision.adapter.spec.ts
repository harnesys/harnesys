import { afterEach, describe, expect, test } from 'bun:test';
import { WorkflowDecisionStepError } from '../../../../domain/workflow/run/workflow-decision.port.ts';
import {
  decisionResponse,
  ORIGINAL_FETCH,
  PNG_DATA_URL,
  request,
  setup,
  stubDecisionFetch,
} from './workflow-decision.adapter.fixtures.ts';

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
});

describe('WorkflowDecisionStepAdapter', () => {
  test('resolves the explicit model, sends decoded image parts and records usage', async () => {
    const { adapter, recorded } = setup();
    const calls = stubDecisionFetch(decisionResponse());
    const output = await adapter.evaluate(
      request({
        state: { summary: 'ok' },
        images: [PNG_DATA_URL],
        model: { provider: 'openrouter', model: 'decider' },
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://openrouter.ai/api/alpha/decisions');
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>;
    expect(body.state).toEqual([
      { type: 'json', value: { summary: 'ok' } },
      { type: 'image_url', image_url: { url: PNG_DATA_URL } },
    ]);
    expect(output).toEqual({
      answers: {
        pass: { type: 'boolean', probability: 0.82 },
        team: {
          type: 'choice',
          choice: 'billing',
          probabilities: { billing: 0.9, sales: 0.1 },
        },
      },
      confidence: { team: 0.9 },
      legend: {},
      usage: { inputTokens: 120, outputTokens: 0, totalTokens: 120, cost: 0.0004 },
      warnings: [],
      modelId: 'decider',
      model: { provider: 'openrouter', model: 'decider' },
    });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.orgId).toBe('org-1');
    expect(recorded[0]?.entry).toMatchObject({
      kind: 'decision',
      purpose: 'workflow.decision',
      status: 'ok',
      model: 'decider',
      modelId: 'model-1',
      agentId: null,
      threadId: null,
      runId: 'wf-run-1',
      usage: { inputTokens: 120, outputTokens: 0, totalTokens: 120, cost: 0.0004 },
    });
  });

  test('resolves the org default decision model via the pinned settings id', async () => {
    const { adapter } = setup();
    const calls = stubDecisionFetch(decisionResponse());
    const output = await adapter.evaluate(request());
    expect(calls).toHaveLength(1);
    expect(output.model).toEqual({ provider: 'openrouter', model: 'decider' });
  });

  test('rejects non-decision models with a clear message', async () => {
    const { adapter, recorded } = setup({ kind: 'chat' });
    await expect(
      adapter.evaluate(request({ model: { provider: 'openrouter', model: 'decider' } })),
    ).rejects.toMatchObject({
      code: 'decision_failed',
      message: expect.stringContaining('is kind chat, not decision'),
    });
    expect(recorded).toHaveLength(0);
  });

  test('rejects orgs without a configured decision model', async () => {
    const { adapter } = setup({ withProvider: false });
    await expect(adapter.evaluate(request())).rejects.toMatchObject({
      code: 'decision_failed',
      message: expect.stringContaining('has no decision model configured'),
    });
  });

  test('rejects unsupported or malformed image data URLs before calling the model', async () => {
    const { adapter, recorded } = setup();
    const calls = stubDecisionFetch(decisionResponse());
    await expect(
      adapter.evaluate(
        request({
          model: { provider: 'openrouter', model: 'decider' },
          images: ['data:image/gif;base64,AQID'],
        }),
      ),
    ).rejects.toMatchObject({
      code: 'decision_failed',
      message: expect.stringContaining('unsupported decision image type'),
    });
    expect(calls).toHaveLength(0);
    expect(recorded).toHaveLength(0);
  });

  test('resolves usage cost from pricing when the provider omits it', async () => {
    const calls: Array<{ orgId: string; input: unknown }> = [];
    const { adapter, recorded } = setup({
      resolveCost: async (orgId, input) => {
        calls.push({ orgId, input });
        return { costUsd: 0.0003 };
      },
    });
    stubDecisionFetch(decisionResponse({ input_tokens: 120, output_tokens: 30 }));
    const output = await adapter.evaluate(
      request({ model: { provider: 'openrouter', model: 'decider' } }),
    );
    expect(output.usage).toEqual({
      inputTokens: 120,
      outputTokens: 30,
      totalTokens: 150,
      cost: 0.0003,
    });
    expect(calls).toEqual([
      {
        orgId: 'org-1',
        input: {
          model: 'decider',
          modelId: 'model-1',
          usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150 },
        },
      },
    ]);
    expect(recorded[0]?.entry).toMatchObject({
      status: 'ok',
      usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150, cost: 0.0003 },
    });
  });

  test('keeps the provider-reported cost as authoritative', async () => {
    let pricingCalls = 0;
    const { adapter } = setup({
      resolveCost: async () => {
        pricingCalls += 1;
        return { costUsd: 9.99 };
      },
    });
    stubDecisionFetch(decisionResponse());
    const output = await adapter.evaluate(
      request({ model: { provider: 'openrouter', model: 'decider' } }),
    );
    expect(output.usage.cost).toBe(0.0004);
    expect(pricingCalls).toBe(0);
  });

  test('succeeds without a cost when pricing lookup fails', async () => {
    const { adapter, recorded } = setup({
      resolveCost: async () => {
        throw new Error('pricing unavailable');
      },
    });
    stubDecisionFetch(decisionResponse({ input_tokens: 120, output_tokens: 0 }));
    const output = await adapter.evaluate(
      request({ model: { provider: 'openrouter', model: 'decider' } }),
    );
    expect(output.usage).toEqual({ inputTokens: 120, outputTokens: 0, totalTokens: 120 });
    expect(output.usage.cost).toBeUndefined();
    expect(recorded[0]?.entry).toMatchObject({
      status: 'ok',
      usage: { inputTokens: 120, outputTokens: 0, totalTokens: 120 },
    });
  });

  test('omits zero fallback cost when no pricing is available', async () => {
    const { adapter } = setup({
      resolveCost: async () => ({ costUsd: 0 }),
    });
    stubDecisionFetch(decisionResponse({ input_tokens: 120, output_tokens: 0 }));
    const output = await adapter.evaluate(
      request({ model: { provider: 'openrouter', model: 'decider' } }),
    );
    expect(output.usage).toEqual({ inputTokens: 120, outputTokens: 0, totalTokens: 120 });
  });

  test('aborts and maps timeouts to decision_timeout', async () => {
    const { adapter, recorded } = setup();
    globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        const abort = () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        };
        if (init?.signal?.aborted === true) {
          abort();
          return;
        }
        init?.signal?.addEventListener('abort', abort, { once: true });
      })) as typeof fetch;
    const error = await adapter
      .evaluate(
        request({
          model: { provider: 'openrouter', model: 'decider' },
          timeoutMs: 5,
        }),
      )
      .then(
        () => undefined,
        (caught: unknown) => caught,
      );
    expect(error).toBeInstanceOf(WorkflowDecisionStepError);
    expect(error).toMatchObject({
      code: 'decision_timeout',
      message: expect.stringContaining('timed out after 5ms'),
      details: { timeoutMs: 5 },
    });
    expect(recorded[0]?.entry).toMatchObject({
      kind: 'decision',
      purpose: 'workflow.decision',
      status: 'error',
    });
  });
});
