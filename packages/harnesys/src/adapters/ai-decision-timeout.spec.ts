import { afterEach, describe, expect, test } from 'bun:test';
import { resetExternalTimeouts } from '../application/external-timeouts.ts';
import type { ModelBinding } from '../ports/models.ts';
import { evaluateDecision } from './ai-decision-provider.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetExternalTimeouts();
});

const DECISION_BINDING: ModelBinding = {
  name: 'openrouter',
  driver: 'openrouter',
  apiKey: 'test-key',
  apiUrl: 'https://openrouter.example.test/api/v1',
  enabled: true,
  model: { id: 'm1', name: 'route-model', kind: 'decision' },
};

describe('evaluateDecision timeout and AbortSignal wiring', () => {
  test('aborts hung decision requests when timeoutMs expires', async () => {
    let observedSignal: AbortSignal | undefined;
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        observedSignal = init?.signal ?? undefined;
        if (init?.signal?.aborted) {
          throw init.signal.reason ?? new Error('aborted');
        }
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      },
      { preconnect: () => {} },
    );

    await expect(
      evaluateDecision(
        DECISION_BINDING,
        {
          state: 'hello',
          questions: {
            route: { type: 'boolean', instructions: 'Promote?' },
          },
        },
        { timeoutMs: 30, maxRetries: 0 },
      ),
    ).rejects.toThrow();
    expect(observedSignal?.aborted).toBe(true);
  });

  test('aborts immediately when caller AbortSignal fires', async () => {
    let observedSignal: AbortSignal | undefined;
    const caller = new AbortController();
    globalThis.fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        observedSignal = init?.signal ?? undefined;
        if (init?.signal?.aborted) {
          throw init.signal.reason ?? new Error('aborted');
        }
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        });
      },
      { preconnect: () => {} },
    );

    const pending = evaluateDecision(
      DECISION_BINDING,
      {
        state: 'hello',
        questions: {
          route: { type: 'boolean', instructions: 'Promote?' },
        },
      },
      { signal: caller.signal, timeoutMs: 10_000, maxRetries: 0 },
    );
    setTimeout(() => caller.abort(new Error('route-cancelled')), 5);
    await expect(pending).rejects.toThrow();
    expect(observedSignal?.aborted).toBe(true);
  });
});
