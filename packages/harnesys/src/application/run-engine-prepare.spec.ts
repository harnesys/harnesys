import { describe, expect, test } from 'bun:test';
import type { AgentDefinition } from '../domain/agent-definition.ts';
import type { Event, Snapshot } from '../domain/snapshot.ts';
import { RUNTIME_VERSION } from '../domain/snapshot.ts';
import { prepareExecuteGraphOpts } from './run-engine-prepare.ts';

const AGENT: AgentDefinition = {
  id: 'agent-1',
  name: 'Agent',
  prompts: { main: { instructions: 'hi' } },
  graph: {
    nodes: {
      entry: {
        type: 'core:start',
      },
      start: {
        type: 'llm:generate',
        model: 'test',
        prompt: 'main',
      },
      done: {
        type: 'core:end',
      },
    },
    edges: [
      { from: 'entry', to: 'start' },
      { from: 'start', to: 'done' },
    ],
  },
};

function makeSnapshot(runId: string, interruptId?: string): Snapshot {
  return {
    sessionId: 'sess-1',
    runId,
    definitionHash: 'def',
    planHash: 'plan',
    sequence: 1,
    status: interruptId === undefined ? 'running' : 'needs_input',
    runtimeVersion: RUNTIME_VERSION,
    initialInput: { text: 'initial' },
    state: {},
    cursor: {
      nodes: {},
      budget: { steps: 0, tokens: 0, startedAt: 1, stops: 0 },
      ...(interruptId === undefined
        ? {}
        : {
            interrupt: {
              interruptId,
              reason: 'ask',
              resumeSchema: {},
              nodeId: 'start',
              source: 'ask_user',
            },
          }),
    },
  };
}

function makeAnswerEvent(runId: string, interruptId: string): Event {
  return {
    eventId: 'ev-ans',
    type: 'hitl.answer',
    timestamp: 2,
    sessionId: 'sess-1',
    runId,
    agentId: AGENT.id,
    sequence: 2,
    metadata: {},
    interruptId,
    payload: { approved: true },
    rejected: false,
    note: 'ok',
  } as Event;
}

function makeUserEvent(runId: string): Event {
  return {
    eventId: 'ev-user',
    type: 'user',
    timestamp: 1,
    sessionId: 'sess-1',
    runId,
    agentId: AGENT.id,
    sequence: 1,
    metadata: {},
    text: 'hello',
  } as Event;
}

function makeArgs(snapshot: Snapshot | null, history: Event[]) {
  const runId = 'run-1';
  return {
    deps: {
      events: {
        tail: async () => history,
      },
      lifecycle: {
        get: async () => null,
      },
      toolRegistry: new Map(),
      models: {} as never,
      toolMessages: {} as never,
      mergeState: () => ({}),
    } as never,
    opts: {
      agent: AGENT,
      state: {
        sessionId: 'sess-1',
        load: async () => snapshot,
        commit: async () => {},
      },
    } as never,
    runId,
    signal: new AbortController().signal,
    hookCache: new Map(),
    runLogger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
    childJournal: () => {},
    ensureChildRun: async () => {},
  };
}

describe('prepareExecuteGraphOpts interruptId matching', () => {
  test('treats hitl.answer as active resume answer only when interruptId matches snapshot cursor interrupt', async () => {
    const history = [makeUserEvent('run-1'), makeAnswerEvent('run-1', 'int-2')];

    const matched = await prepareExecuteGraphOpts(
      makeArgs(makeSnapshot('run-1', 'int-2'), history),
    );
    expect(matched.resumeInterruptId).toBe('int-2');
    expect(matched.resumePayload).toEqual({ approved: true });
    expect(matched.startNodeId).toBe('start');
    expect(matched.input).toBeNull();
  });

  test('ignores stale hitl.answer when snapshot has a different interruptId', async () => {
    const history = [makeUserEvent('run-1'), makeAnswerEvent('run-1', 'int-1')];

    const mismatched = await prepareExecuteGraphOpts(
      makeArgs(makeSnapshot('run-1', 'int-2'), history),
    );
    expect(mismatched.resumeInterruptId).toBeUndefined();
    expect(mismatched.resumePayload).toBeUndefined();
    expect(mismatched.startNodeId).toBeUndefined();
    expect(mismatched.input).toMatchObject({ text: 'hello' });
  });

  test('ignores stale hitl.answer when snapshot has no active interrupt', async () => {
    const history = [makeUserEvent('run-1'), makeAnswerEvent('run-1', 'int-1')];

    const noInterrupt = await prepareExecuteGraphOpts(
      makeArgs(makeSnapshot('run-1', undefined), history),
    );
    expect(noInterrupt.resumeInterruptId).toBeUndefined();
    expect(noInterrupt.resumePayload).toBeUndefined();
    expect(noInterrupt.startNodeId).toBeUndefined();
    expect(noInterrupt.input).toMatchObject({ text: 'hello' });
  });
});
