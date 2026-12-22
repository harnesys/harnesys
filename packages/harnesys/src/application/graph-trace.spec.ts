import { afterEach, describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import { ORG_DECISION_MODEL_REF } from '../domain/agent-graph-model.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelBinding, ModelsPort } from '../ports/models.ts';
import { compileOrThrow } from './compile.ts';
import { type GraphOpts, startGraph } from './graph.ts';
import { eventToSessionEvent } from './run-engine-events.ts';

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
    driver: kind === 'decision' ? 'openrouter' : 'openai-compatible',
    apiUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'test-key',
    enabled: true,
    model: { name: modelName, kind, context_length: 128000 },
  } as ModelBinding;
}

function plainAgent(graphTrace: boolean): AgentDefinition {
  return {
    id: 'agent-trace',
    prompts: { main: { instructions: 'work' } },
    budget: { maxSteps: 20, policy: 'error' },
    ...(graphTrace ? { observability: { graphTrace: true } } : {}),
    graph: {
      nodes: {
        start: { type: 'core:start' },
        think: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
          model: { provider: 'prov', model: 'fast-model' },
        },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'think' },
        { from: 'think', to: 'end' },
      ],
    },
  };
}

async function runPlain(graphTrace: boolean): Promise<Event[]> {
  globalThis.fetch = (async (_url: unknown, _init?: { body?: unknown }) =>
    stopSse()) as typeof fetch;
  const agent = plainAgent(graphTrace);
  const models: ModelsPort = {
    get: async () => bindingOf('fast-model'),
  };
  const events: Event[] = [];
  for await (const event of startGraph({
    agent,
    input: 'hello',
    state: new InMemoryRuntimeState('session-trace'),
    models,
    toolRegistry: new Map(),
    plan: compileOrThrow(agent),
    toolMessages: 'barrier',
    agents: { resolve: () => undefined },
  } as GraphOpts)) {
    events.push(event);
  }
  return events;
}

function traceEvents(events: Event[]): Array<Record<string, unknown>> {
  return events
    .filter((event) => event.type === 'graph.trace')
    .map((event) => event.metadata as Record<string, unknown>);
}

describe('graph.trace', () => {
  test('is not emitted when observability.graphTrace is off', async () => {
    const events = await runPlain(false);
    expect(events.some((event) => event.type === 'graph.trace')).toBe(false);
    expect(events.some((event) => event.type === 'run.completed')).toBe(true);
  });

  test('records node starts, completions and taken edges', async () => {
    const events = await runPlain(true);
    const traces = traceEvents(events);
    expect(traces.some((event) => event.phase === 'node.started' && event.nodeId === 'start')).toBe(
      true,
    );
    expect(
      traces.some(
        (event) =>
          event.phase === 'node.completed' &&
          event.nodeId === 'think' &&
          typeof event.durationMs === 'number',
      ),
    ).toBe(true);
    expect(
      traces.some(
        (event) =>
          event.phase === 'edge' && event.fromNodeId === 'start' && event.toNodeId === 'think',
      ),
    ).toBe(true);
    expect(
      traces.some(
        (event) =>
          event.phase === 'edge' && event.fromNodeId === 'think' && event.toNodeId === 'end',
      ),
    ).toBe(true);
    const mapped = events
      .filter((event) => event.type === 'graph.trace')
      .map((event) => eventToSessionEvent(event));
    expect(mapped.every((event) => event?.type === 'graph.trace')).toBe(true);
  });

  test('records route decisions with confidence and chosen edge', async () => {
    const agent: AgentDefinition = {
      id: 'agent-route-trace',
      prompts: { main: { instructions: 'work' } },
      budget: { maxSteps: 20, policy: 'error' },
      observability: { graphTrace: true },
      graph: {
        nodes: {
          start: { type: 'core:start' },
          route: {
            type: 'control:route',
            routes: [{ key: 'simple' }, { key: 'complex' }],
            model: ORG_DECISION_MODEL_REF,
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
            model: { provider: 'prov', model: 'fast-model' },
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
    const decider = bindingOf('decider', 'decision');
    const models: ModelsPort = {
      decisionModel: () => ({ provider: 'prov', model: 'decider' }),
      get: async (_provider, name) => {
        if (name === 'decider') {
          return decider;
        }
        return bindingOf(name);
      },
    };
    let callIndex = 0;
    globalThis.fetch = (async (_url: unknown, _init?: { body?: unknown }) => {
      callIndex += 1;
      if (callIndex === 1) {
        return new Response(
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
        );
      }
      return stopSse();
    }) as typeof fetch;
    const events: Event[] = [];
    for await (const event of startGraph({
      agent,
      input: 'hello',
      state: new InMemoryRuntimeState('session-route-trace'),
      models,
      toolRegistry: new Map(),
      plan: compileOrThrow(agent),
      toolMessages: 'barrier',
      agents: { resolve: () => undefined },
    } as GraphOpts)) {
      events.push(event);
    }
    const traces = traceEvents(events);
    const completedRoute = traces.find(
      (event) => event.phase === 'node.completed' && event.nodeId === 'route',
    );
    expect(completedRoute).toMatchObject({
      route: 'complex',
      confidence: 0.9,
      model: 'decider',
      status: 'ok',
    });
    expect(
      traces.some(
        (event) =>
          event.phase === 'edge' &&
          event.fromNodeId === 'route' &&
          event.toNodeId === 'deep' &&
          event.when === '$output.route = "complex"',
      ),
    ).toBe(true);
    expect(traces.some((event) => event.nodeId === 'fast')).toBe(false);
  });
});
