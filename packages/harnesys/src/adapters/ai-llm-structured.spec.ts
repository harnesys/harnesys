import { describe, expect, test } from 'bun:test';
import type { ModelBinding } from '../ports/models.ts';
import { callModel, type StreamChunk } from './ai-llm-adapter.ts';

function sseChunk(delta: Record<string, unknown>, finish?: string): string {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock-model',
    choices: [{ index: 0, delta, finish_reason: finish ?? null }],
  })}\n\n`;
}

function bindingOf(apiUrl: string, driver = 'openai-compatible'): ModelBinding {
  return {
    name: 'mock',
    driver: driver as never,
    apiUrl,
    enabled: true,
    model: { name: 'mock-model', context_length: 4096 },
  };
}

const SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
};

async function collect(options: Parameters<typeof callModel>[0]): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = [];
  for await (const chunk of callModel(options)) {
    chunks.push(chunk);
  }
  return chunks;
}

const BASE = {
  prompt: 'Answer in JSON',
  messages: [{ role: 'user', content: 'hi' }],
  toolNames: [],
  signalOrRegistry: undefined,
  outputSchema: SCHEMA,
};

describe('structured output through the AI SDK adapter', () => {
  test('uses Output.object / native json_schema instead of a raw response_format field', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const server = Bun.serve({
      port: 0,
      fetch: async (req) => {
        bodies.push((await req.json()) as Record<string, unknown>);
        const stream = [
          sseChunk({ role: 'assistant', content: '{"ok":true}' }),
          sseChunk({}, 'stop'),
          'data: [DONE]\n\n',
        ].join('');
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
      },
    });
    try {
      const chunks = await collect({ ...BASE, binding: bindingOf(server.url.href) });
      const completed = chunks.find((chunk) => chunk.type === 'completed');
      expect(completed?.type === 'completed' && completed.structured).toEqual({ ok: true });
      expect(bodies[0]?.response_format).toMatchObject({
        type: 'json_schema',
        json_schema: { name: expect.any(String), schema: SCHEMA },
      });
    } finally {
      server.stop(true);
    }
  });

  test('falls back to JSON mode when the provider rejects json_schema', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    const server = Bun.serve({
      port: 0,
      fetch: async (req) => {
        bodies.push((await req.json()) as Record<string, unknown>);
        calls += 1;
        if (calls === 1) {
          return new Response(
            JSON.stringify({ error: { message: 'response_format json_schema is not supported' } }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        }
        const stream = [
          sseChunk({ role: 'assistant', content: '{"ok":false}' }),
          sseChunk({}, 'stop'),
          'data: [DONE]\n\n',
        ].join('');
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
      },
    });
    try {
      const chunks = await collect({ ...BASE, binding: bindingOf(server.url.href) });
      const completed = chunks.find((chunk) => chunk.type === 'completed');
      expect(completed?.type === 'completed' && completed.structured).toEqual({ ok: false });
      expect(bodies).toHaveLength(2);
      expect(bodies[0]?.response_format).toMatchObject({ type: 'json_schema' });
      expect(bodies[1]?.response_format).toMatchObject({ type: 'json_object' });
    } finally {
      server.stop(true);
    }
  });

  test('uses forced tool-call fallback for drivers without native structured output', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const server = Bun.serve({
      port: 0,
      fetch: async (req) => {
        bodies.push((await req.json()) as Record<string, unknown>);
        const stream = [
          sseChunk({
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call_1',
                type: 'function',
                function: { name: 'structured_output', arguments: '{"ok":true}' },
              },
            ],
          }),
          sseChunk({}, 'tool_calls'),
          'data: [DONE]\n\n',
        ].join('');
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
      },
    });
    try {
      const chunks = await collect({
        ...BASE,
        binding: bindingOf(server.url.href),
        structuredMode: 'tool-call',
      });
      const completed = chunks.find((chunk) => chunk.type === 'completed');
      expect(completed?.type === 'completed' && completed.structured).toEqual({ ok: true });
      expect(bodies[0]?.response_format).toBeUndefined();
      expect(bodies[0]?.tool_choice).toMatchObject({
        type: 'function',
        function: { name: 'structured_output' },
      });
    } finally {
      server.stop(true);
    }
  });
});
