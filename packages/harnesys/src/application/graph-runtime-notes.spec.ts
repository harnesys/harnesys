import { afterEach, describe, expect, test } from 'bun:test';
import { InMemoryRuntimeState } from '../adapters/in-memory-runtime-state.ts';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { HookBinding, HookEffect } from '../domain/hook.ts';
import type { Event } from '../domain/snapshot.ts';
import { planCapability } from '../packs/plan/index.ts';
import type { ModelsPort } from '../ports/models.ts';
import type { PlanPort, PlanSnapshot } from '../ports/plan.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { compileOrThrow } from './compile.ts';
import { startGraph } from './graph.ts';
import type { HookBus } from './hooks/bus.ts';
import type { HookEmitCtx } from './hooks/emit-hook.ts';
import { contextNoteProvider, type LlmNoteProvider } from './llm-notes.ts';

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

const SCOPE = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'session-1',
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

function agentOf(budgetSteps: number): AgentDefinition {
  return {
    id: 'agent-1',
    prompts: { main: { instructions: 'work' } },
    model: { provider: 'prov', model: 'main-model' },
    budget: { maxSteps: budgetSteps, policy: 'ask' },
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
        { from: 'think', to: 'end' },
        { from: 'act', to: 'think' },
      ],
    },
  };
}

interface CapturedBody {
  messages?: Array<{ role?: string; content?: unknown }>;
}

function parseBody(raw: string): CapturedBody {
  return JSON.parse(raw) as CapturedBody;
}

function bodyText(raw: string): string {
  return String(
    parseBody(raw)
      .messages?.map((m) => String(m.content ?? ''))
      .join('\n') ?? '',
  );
}

function tailNoteText(raw: string): string {
  const messages = parseBody(raw).messages ?? [];
  const last = messages.at(-1);
  const content = String(last?.content ?? '');
  return last?.role === 'user' && content.includes('Runtime notes (refreshed before this step):')
    ? content
    : '';
}

async function runGraph(input: {
  agent: AgentDefinition;
  tools: ToolDefinition[];
  notes?: LlmNoteProvider[];
  channelFacts?: string;
  hooks?: HookEmitCtx;
}): Promise<{ events: Event[]; bodies: string[]; state: InMemoryRuntimeState }> {
  const state = new InMemoryRuntimeState('session-1');
  const bodies: string[] = [];
  let requestIndex = 0;
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    bodies.push(String(init?.body ?? ''));
    return requestIndex++ === 0 ? toolCallSse('{"q":"a"}') : stopSse();
  }) as typeof fetch;
  const events: Event[] = [];
  for await (const ev of startGraph({
    agent: input.agent,
    input: { text: 'hi' },
    state,
    models: MODELS,
    toolRegistry: new Map(input.tools.map((entry) => [entry.name, entry])),
    plan: compileOrThrow(input.agent),
    toolMessages: 'barrier',
    paths: { cwd: process.cwd() },
    agents: { resolve: () => undefined },
    ...(input.notes === undefined ? {} : { notes: input.notes }),
    ...(input.channelFacts === undefined ? {} : { channelFacts: input.channelFacts }),
    ...(input.hooks === undefined ? {} : { hooks: input.hooks }),
  })) {
    events.push(ev);
  }
  return { events, bodies, state };
}

function snapshotOf(overview: string, firstDone: boolean): PlanSnapshot {
  return {
    id: 'plan-1',
    status: 'in_progress',
    overview,
    items: [
      {
        id: 'a',
        order: 1,
        title: 'Task A',
        description: 'first task',
        status: firstDone ? 'completed' : 'pending',
      },
      {
        id: 'b',
        order: 2,
        title: 'Task B',
        description: 'second task',
        status: 'pending',
      },
    ],
  };
}

describe('runtime note delivery', () => {
  test('persists static context once and recites active-plan and budget warnings per call', async () => {
    let done = false;
    const planPort: PlanPort = {
      get: async () => snapshotOf('deliver', done),
      save: async () => snapshotOf('deliver', done),
      updateItems: async () => snapshotOf('deliver', done),
      delete: async () => ({ deleted: true }),
    };
    const created = planCapability.create({ ports: { plan: planPort }, spec: {}, scope: SCOPE });
    const planNotes: LlmNoteProvider[] = [];
    if (Array.isArray(created.notes)) {
      planNotes.push(...created.notes);
    } else if (created.notes !== undefined) {
      planNotes.push(created.notes);
    }
    const echo: ToolDefinition = {
      name: 'echo',
      description: 'echo back',
      input: { type: 'object', properties: {} },
      execute: () => {
        done = true;
        return 'done';
      },
    };
    const { events, bodies, state } = await runGraph({
      agent: agentOf(6),
      tools: [echo],
      notes: planNotes,
      channelFacts: 'Group facts: full replay of three members.',
    });
    expect(bodies).toHaveLength(2);
    const req1 = bodies[0] ?? '';
    const req2 = bodies[1] ?? '';
    const tail1 = tailNoteText(req1);
    const tail2 = tailNoteText(req2);
    expect(tail1).toContain('<active-plan>');
    expect(tail1).toContain('Next task: id:a "Task A"');
    expect(tail1).not.toContain('Next task: id:b');
    expect(tail1).not.toContain('<budget>');
    expect(tail2).toContain('<active-plan>');
    expect(tail2).toContain('Next task: id:b "Task B"');
    expect(tail2).toContain('<budget>');
    expect(tail2).toContain('steps remaining: 3/6');
    expect(tail2).toContain('finish the current work');

    expect(bodyText(req1)).toContain('<channel>\nGroup facts: full replay of three members.');
    expect(bodyText(req1)).toContain('Run budget: 6 steps.');
    expect(bodyText(req1)).toContain('Budget policy: ask');
    expect(bodyText(req2)).toContain('Run budget: 6 steps.');
    expect(bodyText(req2).split('<channel>')).toHaveLength(2);
    expect(bodyText(req2).split('Run budget: 6 steps.').length - 1).toBe(1);

    const contextKinds = events
      .filter((ev) => ev.type === 'context.event')
      .map((ev) => (ev.metadata as { kind?: string }).kind);
    expect(contextKinds).toContain('channel');
    expect(contextKinds).toContain('budget_policy');
    expect(contextKinds.filter((kind) => kind === 'channel')).toHaveLength(1);
    expect(contextKinds.filter((kind) => kind === 'budget_policy')).toHaveLength(1);
    const snap = await state.load();
    const messages = (snap?.state.messages ?? []) as Array<Record<string, unknown>>;
    expect(messages.filter((m) => m.contextKind === 'channel')).toHaveLength(1);
    expect(messages.filter((m) => m.contextKind === 'budget_policy')).toHaveLength(1);
    expect(JSON.stringify(messages)).not.toContain('<active-plan>');
  });

  test('refreshes run-scoped context mid-run but keeps turn-scoped providers at core:start', async () => {
    let capabilityText = 'Tool alpha is unavailable: denied by permission.';
    let teamCalls = 0;
    const echo: ToolDefinition = {
      name: 'echo',
      description: 'echo back',
      input: { type: 'object', properties: {} },
      execute: () => {
        capabilityText = 'Tool beta is unavailable: runtime-unavailable.';
        return 'done';
      },
    };
    const capabilityProvider = contextNoteProvider(
      'capabilities',
      () => [{ tag: 'capabilities', text: capabilityText }],
      { refresh: 'run' },
    );
    const turnProvider = contextNoteProvider('team', () => {
      teamCalls += 1;
      return [{ tag: 'team', text: 'Team card' }];
    });
    const { bodies, events, state } = await runGraph({
      agent: agentOf(20),
      tools: [echo],
      notes: [capabilityProvider, turnProvider],
    });
    expect(bodies).toHaveLength(2);
    expect(teamCalls).toBe(1);
    expect(bodyText(bodies[0] ?? '')).toContain('Tool alpha is unavailable');
    expect(bodyText(bodies[0] ?? '')).not.toContain('Tool beta is unavailable');
    expect(bodyText(bodies[1] ?? '')).toContain('Tool alpha is unavailable');
    expect(bodyText(bodies[1] ?? '')).toContain('Tool beta is unavailable');
    expect(bodyText(bodies[1] ?? '')).toContain(
      'Supersedes earlier unavailable capabilities context.',
    );
    expect(tailNoteText(bodies[1] ?? '')).not.toContain('<capabilities>');
    const capabilityEvents = events.filter(
      (ev) =>
        ev.type === 'context.event' && (ev.metadata as { kind?: string }).kind === 'capabilities',
    );
    expect(capabilityEvents).toHaveLength(2);
    const snap = await state.load();
    const messages = (snap?.state.messages ?? []) as Array<Record<string, unknown>>;
    expect(messages.filter((m) => m.contextKind === 'capabilities')).toHaveLength(2);
    expect(messages.filter((m) => m.contextKind === 'team')).toHaveLength(1);
  });

  test('persists hook context cumulatively instead of repeating it in the tail', async () => {
    const deferred: HookEffect[] = [];
    const binding: HookBinding = {
      id: 'hook-1',
      origin: 'host',
      event: 'SessionStart',
      handler: { type: 'inline', fn: () => undefined },
      vars: { pluginRoot: '', pluginData: '' },
    };
    const bus: HookBus = {
      emit: async (event) =>
        event === 'SessionStart'
          ? {
              effects: [{ kind: 'context', text: 'Session start rule.' }],
              diagnostics: [],
            }
          : { effects: [], diagnostics: [] },
      emitNotification: () => undefined,
      drainDeferred: () => deferred.splice(0, deferred.length),
      bindings: () => [binding],
      close: async () => undefined,
    };
    const hooks: HookEmitCtx = {
      bus,
      sessionId: 'session-1',
      runId: 'run-1',
      agentId: 'agent-1',
      threadId: 'session-1',
      cwd: process.cwd(),
      permissionMode: 'default',
    };
    const echo: ToolDefinition = {
      name: 'echo',
      description: 'echo back',
      input: { type: 'object', properties: {} },
      execute: () => {
        deferred.push({ kind: 'context', text: 'Deferred hook note.' });
        return 'done';
      },
    };
    const { bodies, events, state } = await runGraph({
      agent: agentOf(20),
      tools: [echo],
      hooks,
    });
    expect(bodies).toHaveLength(2);
    expect(bodies.some((raw) => raw.includes('Runtime notes'))).toBe(false);
    expect(bodyText(bodies[0] ?? '')).toContain('<hooks>\nSession start rule.');
    expect(bodyText(bodies[1] ?? '')).toContain('Session start rule.');
    expect(bodyText(bodies[1] ?? '')).toContain('Deferred hook note.');
    expect(bodyText(bodies[1] ?? '')).toContain('Supersedes earlier hook context.');
    const hookEvents = events.filter(
      (ev) => ev.type === 'context.event' && (ev.metadata as { kind?: string }).kind === 'hooks',
    );
    expect(hookEvents).toHaveLength(2);
    const snap = await state.load();
    const messages = (snap?.state.messages ?? []) as Array<Record<string, unknown>>;
    const hookMessages = messages.filter((m) => m.contextKind === 'hooks');
    expect(hookMessages).toHaveLength(2);
    expect(String(hookMessages[1]?.content)).toContain('Session start rule.');
    expect(String(hookMessages[1]?.content)).toContain('Deferred hook note.');
  });
});
