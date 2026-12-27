import { afterEach, describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { ModelBinding } from 'harnesys';
import { evaluateSpan, type ResolvedVerdict } from './content-guard-decision.ts';

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function installFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
): void {
  globalThis.fetch = Object.assign(handler, { preconnect: originalFetch.preconnect });
}

function bindingOf(driver = 'openrouter'): ModelBinding {
  return {
    name: 'test-provider',
    driver: driver as never,
    apiKey: 'test-key',
    enabled: true,
    model: { name: 'decision-model', kind: 'decision' },
  };
}

function spanInput(timeoutMs: number, binding = bindingOf()) {
  return {
    binding,
    question: { type: 'choice' as const, instructions: 'classify', criteria: { none: 'none' } },
    text: 'some text',
    signals: [],
    seam: 'tool_output' as const,
    record: async () => {},
    logger: new SilentLogger(),
    orgId: 'org-1',
    timeoutMs,
    attribution: {},
  };
}

describe('evaluateSpan skip reasons', () => {
  test('reports timeout when the decision call is aborted by the scan timeout', async () => {
    installFetch((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        const onAbort = () => reject(new Error('aborted'));
        if (init?.signal?.aborted) {
          onAbort();
          return;
        }
        init?.signal?.addEventListener('abort', onAbort, { once: true });
      });
    });
    const outcome = await evaluateSpan(spanInput(10));
    expect(outcome).toBe('timeout');
  });

  test('reports invalid when the decision call fails for another reason', async () => {
    const outcome = await evaluateSpan(spanInput(5_000, bindingOf('unsupported-driver')));
    expect(outcome).toBe('invalid');
  });

  test('returns a resolved verdict on a readable answer', async () => {
    installFetch(
      async () =>
        new Response(
          JSON.stringify({
            id: 'gen-1',
            model: 'decision-model',
            answers: {
              content: {
                type: 'choice',
                choice: 'none',
                probabilities: { none: 1 },
                confidence: 1,
              },
            },
            usage: { input_tokens: 10, output_tokens: 0 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const outcome = (await evaluateSpan(spanInput(5_000))) as ResolvedVerdict;
    expect(outcome.verdict).toEqual({
      score: 1,
      label: 'none',
      signals: [],
    });
  });
});
