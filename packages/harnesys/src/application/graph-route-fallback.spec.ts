import { afterEach, describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import { ORG_DECISION_MODEL_REF } from '../domain/agent-graph-model.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelBinding, ModelsPort } from '../ports/models.ts';
import { compileOrThrow } from './compile.ts';
import { startGraph } from './graph.ts';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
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

function stopSse(): Response {
  return sseResponse([
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'fast-model',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'done' } }],
    }),
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'fast-model',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    }),
  ]);
}

function bindingOf(modelName: string, kind: 'chat' | 'decision' = 'chat'): ModelBinding {
  return {
    name: 'prov',
    driver: kind === 'decision' ? 'groq' : 'openai-compatible',
    apiUrl: 'http://127.0.0.1:9/v1',
    enabled: true,
    model: { name: modelName, kind, context_length: 128000 },
  } as ModelBinding;
}

function agentWith(onError?: 'fail' | 'default'): AgentDefinition {
  return {
    id: 'agent-route',
    prompts: { main: { instructions: 'work' } },
    budget: { maxSteps: 20, policy: 'error' },
    graph: {
      nodes: {
        start: { type: 'core:start' },
        route: {
          type: 'control:route',
          routes: [{ key: 'simple' }, { key: 'complex' }],
          model: ORG_DECISION_MODEL_REF,
          ...(onError === undefined ? {} : { onError }),
        },
        fast: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
          model: { provider: 'prov', model: 'fast-model' },
        },
        deep: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
          model: { provider: 'prov', model: 'deep-model' },
        },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'route' },
        { from: 'route', to: 'deep', when: '$output.route = "complex"' },
        { from: 'route', to: 'fast' },
        { from: 'fast', to: 'end' },
        { from: 'deep', to: 'end' },
      ],
      primary: 'fast',
    },
  };
}

async function runRouteGraph(
  agent: AgentDefinition,
  port: ModelsPort,
  responder?: (callIndex: number, body: string) => Response,
): Promise<{ events: Event[]; bodies: string[]; error?: unknown }> {
  const bodies: string[] = [];
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = String(init?.body ?? '');
    bodies.push(body);
    return responder?.(bodies.length - 1, body) ?? stopSse();
  }) as typeof fetch;
  const events: Event[] = [];
  try {
    for await (const event of startGraph({
      agent,
      input: 'hello',
      state: new InMemoryRuntimeState('session-route'),
      models: port,
      toolRegistry: new Map(),
      plan: compileOrThrow(agent),
      toolMessages: 'barrier',
      agents: { resolve: () => undefined },
    })) {
      events.push(event);
    }
    return { events, bodies };
  } catch (error) {
    return { events, bodies, error };
  }
}

function portWithDecision(
  decisionCoords: () =>
    | { provider: string; model: string }
    | undefined
    | Promise<{ provider: string; model: string } | undefined>,
  decisionBinding?: ModelBinding,
): ModelsPort {
  return {
    decisionModel: decisionCoords,
    get: async (_provider, name) => {
      if (name === 'fast-model' || name === 'deep-model') {
        return bindingOf(name);
      }
      if (decisionBinding !== undefined && name === decisionBinding.model.name) {
        return decisionBinding;
      }
      throw new Error(`model ${name} not found`);
    },
  };
}

describe('control:route onError fallback', () => {
  test('routes to the deep generation node with the org decision model', async () => {
    const decider: ModelBinding = {
      name: 'openrouter',
      driver: 'openrouter',
      apiUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'test-key',
      enabled: true,
      model: { name: 'decider', kind: 'decision', context_length: 128000 },
    } as ModelBinding;
    const { events, bodies, error } = await runRouteGraph(
      agentWith('default'),
      portWithDecision(() => ({ provider: 'openrouter', model: 'decider' }), decider),
      (callIndex) =>
        callIndex === 0
          ? new Response(
              JSON.stringify({
                id: 'dec-1',
                model: 'decider',
                answers: {
                  route: {
                    type: 'choice',
                    choice: 'complex',
                    probabilities: { simple: 0.1, complex: 0.9 },
                    confidence: 0.9,
                  },
                },
                usage: { input_tokens: 10, output_tokens: 0 },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            )
          : stopSse(),
    );
    expect(error).toBeUndefined();
    expect(events.some((event) => event.type === 'run.failed')).toBe(false);
    const completed = events.find(
      (event) =>
        event.type === 'model.completed' &&
        (event.metadata as Record<string, unknown> | undefined)?.purpose === 'graph.route',
    );
    const meta = completed?.metadata as Record<string, unknown> | undefined;
    expect(meta?.route).toBe('complex');
    expect(meta?.modelSource).toBe('org-decision');
    const generationBody = JSON.parse(bodies[1] ?? '{}') as { model?: string };
    expect(generationBody.model).toBe('deep-model');
  });

  test('takes the default edge to the default generation node when no decision model is connected', async () => {
    const { events, bodies, error } = await runRouteGraph(
      agentWith('default'),
      portWithDecision(() => undefined),
    );
    expect(error).toBeUndefined();
    expect(events.some((event) => event.type === 'run.failed')).toBe(false);
    expect(events.some((event) => event.type === 'run.completed')).toBe(true);
    const failedRoute = events.find((event) => event.type === 'model.failed');
    expect((failedRoute?.metadata as Record<string, unknown> | undefined)?.fallback).toBe(true);
    expect((failedRoute?.metadata as Record<string, unknown> | undefined)?.code).toBe(
      'model_unresolved',
    );
    const body = JSON.parse(bodies[0] ?? '{}') as { model?: string };
    expect(body.model).toBe('fast-model');
  });

  test('takes the default edge when the decision model call fails', async () => {
    const decider = bindingOf('decider', 'decision');
    const { events, bodies, error } = await runRouteGraph(
      agentWith('default'),
      portWithDecision(() => ({ provider: 'prov', model: 'decider' }), decider),
    );
    expect(error).toBeUndefined();
    expect(events.some((event) => event.type === 'run.failed')).toBe(false);
    expect(events.some((event) => event.type === 'run.completed')).toBe(true);
    const failedRoute = events.find((event) => event.type === 'model.failed');
    expect((failedRoute?.metadata as Record<string, unknown> | undefined)?.fallback).toBe(true);
    const body = JSON.parse(bodies[0] ?? '{}') as { model?: string };
    expect(body.model).toBe('fast-model');
  });

  test('still fails the run without onError: default', async () => {
    const { events, error } = await runRouteGraph(
      agentWith(),
      portWithDecision(() => undefined),
    );
    expect(error).toBeDefined();
    expect(events.some((event) => event.type === 'run.failed')).toBe(true);
  });
});
