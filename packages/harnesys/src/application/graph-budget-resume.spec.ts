import { afterEach, describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentBudget, AgentDefinition } from '../domain/agent-definition.ts';
import type { Event } from '../domain/snapshot.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { compileOrThrow } from './compile.ts';
import { type GraphOpts, startGraph } from './graph.ts';

const MODELS: ModelsPort = {
  get: async () =>
    ({
      name: 'main-model',
      driver: 'openai-compatible',
      apiUrl: 'http://127.0.0.1:9/v1',
      enabled: true,
      model: { name: 'main-model', context_length: 128000 },
    }) as never,
};

const ECHO: ToolDefinition = {
  name: 'echo',
  description: 'echo back',
  input: { type: 'object', properties: {} },
  execute: () => 'done',
};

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

function toolCallSse(argsJson: string, name = 'echo'): Response {
  return sseResponse([
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'main-model',
      choices: [
        {
          index: 0,
          delta: {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call1',
                type: 'function',
                function: { name, arguments: argsJson },
              },
            ],
          },
        },
      ],
    }),
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'main-model',
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    }),
  ]);
}

function stopSse(): Response {
  return sseResponse([
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'main-model',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'done' } }],
    }),
    JSON.stringify({
      id: 'c1',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'main-model',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    }),
  ]);
}

function agentOf(budget: AgentBudget): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    model: { provider: 'prov', model: 'main-model' },
    budget,
    graph: {
      nodes: {
        start: { type: 'core:start' },
        think: {
          type: 'llm:generate',
          prompt: 'main',
          messages: '$state.messages',
          tools: ['echo'],
        },
        act: { type: 'tool:call', calls: '$output.toolCalls', concurrency: 'parallel' },
        end: { type: 'core:end' },
      },
      edges: [
        { from: 'start', to: 'think' },
        { from: 'think', to: 'act', when: '$output.finishReason = "tool-calls"' },
        { from: 'think', to: 'end', when: '$output.finishReason = "stop"' },
        { from: 'think', to: 'end' },
        { from: 'act', to: 'think' },
      ],
    },
  };
}

async function runGraph(
  state: InMemoryRuntimeState,
  agent: AgentDefinition,
  responder: (requestIndex: number) => Response,
  opts: Partial<GraphOpts> = {},
): Promise<{ events: Event[]; bodies: string[] }> {
  const bodies: string[] = [];
  let requestIndex = 0;
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    bodies.push(String(init?.body ?? ''));
    return responder(requestIndex++);
  }) as typeof fetch;
  const events: Event[] = [];
  for await (const ev of startGraph({
    agent,
    input: { text: 'hi' },
    state,
    models: MODELS,
    toolRegistry: new Map([[ECHO.name, ECHO]]),
    plan: compileOrThrow(agent),
    toolMessages: 'barrier',
    paths: { cwd: process.cwd() },
    agents: { resolve: () => undefined },
    ...opts,
  })) {
    events.push(ev);
  }
  return { events, bodies };
}

function meta(ev: Event): Record<string, unknown> {
  return (ev.metadata ?? {}) as Record<string, unknown>;
}

function tailText(body: string): string {
  const parsed = JSON.parse(body) as { messages?: Array<{ role?: string; content?: unknown }> };
  const last = parsed.messages?.at(-1);
  return String(last?.content ?? '');
}

describe('budget pause and resume', () => {
  test('continue executes the pending tool and does not double-count the resume step', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 10, policy: 'ask' });
    const first = await runGraph(state, agent, () => toolCallSse('{"q":"x"}'));
    const stops = first.events.filter((ev) => ev.type === 'interrupt.triggered');
    expect(stops).toHaveLength(1);
    expect(first.events.filter((ev) => ev.type === 'tool.skipped')).toHaveLength(0);
    const snap = await state.load();
    const resume = await runGraph(state, agent, () => stopSse(), {
      startNodeId: snap?.cursor.interrupt?.nodeId,
      outputHint: snap?.cursor.interrupt?.output ?? null,
      resumePayload: { approved: true },
      resumeInterruptId: String(meta(stops[0] as Event).interruptId ?? ''),
    });
    expect(resume.events.filter((ev) => ev.type === 'tool.skipped')).toHaveLength(0);
    expect(resume.events.some((ev) => ev.type === 'run.completed')).toBe(true);
    expect(resume.bodies).toHaveLength(1);
    const tail = tailText(resume.bodies[0] ?? '');
    expect(tail).toContain('Run budget: 15 steps');
    expect(tail).not.toContain('this is your last step');
    const extended = resume.events.find((ev) => ev.type === 'budget.extended');
    expect(meta(extended as Event)).toMatchObject({ kind: 'steps', amount: 5, limit: 15 });
  });

  test('a final answer at the budget boundary completes instead of parking', async () => {
    const state = new InMemoryRuntimeState('session-1');
    const agent = agentOf({ maxSteps: 6, policy: 'ask' });
    const { events, bodies } = await runGraph(state, agent, (index) =>
      index < 2 ? toolCallSse(`{"q":"${index}"}`) : stopSse(),
    );
    expect(bodies).toHaveLength(3);
    expect(events.filter((ev) => ev.type === 'interrupt.triggered')).toHaveLength(0);
    expect(events.some((ev) => ev.type === 'run.completed')).toBe(true);
    const snap = await state.load();
    expect(snap?.status).toBe('completed');
  });
});
