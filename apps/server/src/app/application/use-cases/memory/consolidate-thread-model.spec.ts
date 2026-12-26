import { afterEach, describe, expect, test } from 'bun:test';
import type { ModelBinding } from 'harnesys';
import type { ModelCallEntry } from '../../../domain/usage/model-call-ledger.port.ts';
import { completeAndRecord } from './consolidate-thread-model.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(handler: () => Response): void {
  globalThis.fetch = Object.assign(async () => handler(), { preconnect: () => {} });
}

function memorySse(): Response {
  const encoder = new TextEncoder();
  const chunks = [
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'memory-model',
      choices: [{ index: 0, delta: { role: 'assistant', content: '{"facts":[]}' } }],
    }),
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'memory-model',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
    }),
  ];
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const binding: ModelBinding = {
  name: 'prov',
  driver: 'openai-compatible',
  apiUrl: 'http://127.0.0.1:9/v1',
  enabled: true,
  model: { id: 'model-1', name: 'memory-model', kind: 'chat' },
};

describe('completeAndRecord', () => {
  test('records memory model calls with attribution and usage', async () => {
    stubFetch(memorySse);
    const recorded: ModelCallEntry[] = [];
    const result = await completeAndRecord({
      record: async (entry) => {
        recorded.push(entry);
      },
      purpose: 'memory.consolidate',
      agentId: 'agent-1',
      threadId: 'thread-1',
      runId: 'run-1',
      binding,
      coords: { provider: 'prov', model: 'memory-model', modelId: 'model-1' },
      prompt: 'extract facts',
    });

    expect(result?.finishReason).toBe('stop');
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      kind: 'chat',
      purpose: 'memory.consolidate',
      status: 'ok',
      model: 'memory-model',
      modelId: 'model-1',
      agentId: 'agent-1',
      threadId: 'thread-1',
      runId: 'run-1',
    });
    expect(recorded[0]?.usage).toBeDefined();
    expect(recorded[0]?.durationMs).toBeGreaterThanOrEqual(0);
  });
});
