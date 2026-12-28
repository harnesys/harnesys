import { describe, expect, test } from 'bun:test';
import type { MemoryRecord, MemoryScopeId, SessionEvent } from 'harnesys';
import { MemoryAgents, memoryAgent } from '../../application/threads/agent.fakes.ts';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
import { AgentSemanticStorePort } from '../../domain/agent/agent-memory.port.ts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type { EvalRunnerHandle } from '../../domain/eval/eval-runner.port.ts';
import {
  EMPTY_THREAD_WORK_STATE,
  LocalExecutorPort,
  type ThreadWorkState,
} from '../../domain/thread/local-executor.port.ts';
import { HarnessAgentRunner } from './harness-agent-runner.ts';

const ORG_ID = 'org-1';
const THREAD_ID = '11111111-1111-4111-8111-111111111111';
const RUN_1 = '22222222-2222-4222-8222-222222222222';
const RUN_2 = '33333333-3333-4333-8333-333333333333';

function work(overrides: Partial<ThreadWorkState> = {}): ThreadWorkState {
  return { ...EMPTY_THREAD_WORK_STATE, ...overrides };
}

function userEvent(runId: string, text: string): SessionEvent {
  return { type: 'user', runId, text } as SessionEvent;
}

interface MemoryCall {
  scope: MemoryScopeId;
  query: Record<string, unknown>;
}

interface HarnessOptions {
  readonly eventsByRun: Record<string, SessionEvent[]>;
  readonly threadEvents: SessionEvent[];
  readonly workStates: ThreadWorkState[];
  readonly cancelCalls?: Array<{ orgId: string; threadId: string; runId: string }>;
  readonly sendRunIds?: string[];
  readonly sendCalls?: Array<{ threadId: string; text: string }>;
  readonly createThreadCalls?: { count: number };
  readonly trackSentThreadEvents?: boolean;
  readonly agents?: MemoryAgents;
  readonly factsByAgentName?: Record<string, MemoryRecord[]>;
  readonly memoryCalls?: MemoryCall[];
  readonly memoryError?: Error;
}

function runnerOf(options: HarnessOptions): HarnessAgentRunner {
  let workIndex = 0;
  let sendIndex = 0;
  const executor = Object.assign(Object.create(LocalExecutorPort.prototype), {
    threadWorkState: async () => {
      const index = Math.min(workIndex, options.workStates.length - 1);
      workIndex += 1;
      return options.workStates[index] ?? work();
    },
    events: async () => ({
      listByThread: async () => options.threadEvents,
    }),
  }) as LocalExecutorPort;
  const createThread = Object.assign(Object.create(CreateThreadUseCase.prototype), {
    execute: async () => {
      if (options.createThreadCalls !== undefined) {
        options.createThreadCalls.count += 1;
      }
      return { id: THREAD_ID };
    },
  }) as CreateThreadUseCase;
  const sendThreadRun = Object.assign(Object.create(SendThreadRunUseCase.prototype), {
    execute: async (input: { threadId: string; body: { text: string } }) => {
      options.sendCalls?.push({ threadId: input.threadId, text: input.body.text });
      const runId = options.sendRunIds?.[sendIndex] ?? RUN_1;
      sendIndex += 1;
      if (options.trackSentThreadEvents === true) {
        options.threadEvents.push(userEvent(runId, input.body.text));
      }
      return { status: 'queued', runId, threadId: THREAD_ID };
    },
  }) as SendThreadRunUseCase;
  const streamRunEvents = Object.assign(Object.create(StreamRunEventsUseCase.prototype), {
    execute: async ({ runId }: { runId: string }) =>
      (async function* (): AsyncGenerator<SessionEvent> {
        for (const event of options.eventsByRun[runId] ?? []) {
          yield event;
        }
      })(),
  }) as StreamRunEventsUseCase;
  const cancelRun = Object.assign(Object.create(CancelRunUseCase.prototype), {
    execute: async (input: { orgId: string; threadId: string; runId: string }) => {
      options.cancelCalls?.push(input);
      return { ok: true as const };
    },
  }) as CancelRunUseCase;
  const agents = options.agents ?? new MemoryAgents();
  if (options.agents === undefined) {
    agents.seed(memoryAgent({ id: 'agent-1', orgId: ORG_ID, name: 'Agent' }));
  }
  const semantic = Object.assign(Object.create(AgentSemanticStorePort.prototype), {
    list: async (scope: MemoryScopeId, query: Record<string, unknown>) => {
      options.memoryCalls?.push({ scope, query });
      if (options.memoryError !== undefined) {
        throw options.memoryError;
      }
      return options.factsByAgentName?.[scope.agentName] ?? [];
    },
  }) as AgentSemanticStorePort;
  const logger = {
    child: () => logger,
    warn: () => undefined,
  };
  return new HarnessAgentRunner(
    createThread,
    sendThreadRun,
    streamRunEvents,
    cancelRun,
    executor,
    agents,
    semantic,
    logger as never,
  );
}

function request() {
  return {
    orgId: ORG_ID,
    benchId: 'bench-1',
    participantId: 'participant-1',
    runId: 'eval-run-1',
    attempt: 0,
    prompt: 'do the task',
    principal: {
      kind: 'user' as const,
      userId: 'user-1',
      capabilities: ['desk.write'],
      orgId: ORG_ID,
      isHostAdmin: false,
    },
    target: { kind: 'agent' as const, agentId: 'agent-1' },
    label: 'Agent',
    benchTitle: 'Bench',
  };
}

async function collect(handle: EvalRunnerHandle): Promise<EvalStreamEvent[]> {
  const events: EvalStreamEvent[] = [];
  for await (const event of handle.events) {
    events.push(event);
  }
  return events;
}

describe('HarnessAgentRunner memory snapshots', () => {
  test('snapshots visible facts after each turn and final snapshot before terminal', async () => {
    const memoryCalls: MemoryCall[] = [];
    const facts: MemoryRecord[] = [
      {
        id: 'f1',
        scope: 'long',
        text: 'User lives in Paris',
        key: 'city',
        createdAt: '2026-12-19T00:00:00.000Z',
        updatedAt: '2026-12-19T00:00:00.000Z',
        source: 'agent',
      },
      {
        id: 'f2',
        scope: 'session',
        text: 'Prefers tea',
        createdAt: '2026-12-19T00:00:00.000Z',
        updatedAt: '2026-12-19T00:00:00.000Z',
        source: 'agent',
      },
    ];
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [{ type: 'done', text: 'first answer' }],
        [RUN_2]: [{ type: 'done', text: 'final answer' }],
      },
      threadEvents: [],
      workStates: [work(), work()],
      sendRunIds: [RUN_1, RUN_2],
      trackSentThreadEvents: true,
      factsByAgentName: { Agent: facts },
      memoryCalls,
    });
    const events = await collect(
      await runner.start({
        ...request(),
        turns: [
          { role: 'user', text: 'first' },
          { role: 'user', text: 'second' },
        ],
      }),
    );
    expect(memoryCalls).toEqual([
      { scope: { orgId: ORG_ID, agentName: 'Agent', threadId: THREAD_ID }, query: {} },
      { scope: { orgId: ORG_ID, agentName: 'Agent', threadId: THREAD_ID }, query: {} },
    ]);
    const snapshots = events.filter((event) => event.type === 'memory.snapshot');
    expect(snapshots.map((event) => ('afterTurn' in event ? event.afterTurn : null))).toEqual([
      1,
      2,
      null,
    ]);
    for (const snapshot of snapshots) {
      if (snapshot.type !== 'memory.snapshot') {
        continue;
      }
      expect(snapshot.facts).toEqual([
        { text: 'User lives in Paris', key: 'city', scope: 'long' },
        { text: 'Prefers tea', scope: 'session' },
      ]);
    }
    expect(events.at(-1)).toEqual({ type: 'run.completed', finalText: 'final answer' });
  });

  test('snapshots the ephemeral target agent instead of the source agent', async () => {
    const agents = new MemoryAgents();
    agents.seed(memoryAgent({ id: 'agent-1', orgId: ORG_ID, name: 'Source' }));
    agents.seed(memoryAgent({ id: 'ephemeral-1', orgId: ORG_ID, name: 'Eval Lab Ephemeral' }));
    const memoryCalls: MemoryCall[] = [];
    const runner = runnerOf({
      eventsByRun: { [RUN_1]: [{ type: 'done', text: 'ok' }] },
      threadEvents: [],
      workStates: [work()],
      agents,
      factsByAgentName: {
        Source: [
          {
            id: 'source-fact',
            scope: 'long',
            text: 'source memory',
            createdAt: '2026-12-19T00:00:00.000Z',
            updatedAt: '2026-12-19T00:00:00.000Z',
            source: 'agent',
          },
        ],
        'Eval Lab Ephemeral': [
          {
            id: 'ephemeral-fact',
            scope: 'long',
            text: 'ephemeral memory',
            createdAt: '2026-12-19T00:00:00.000Z',
            updatedAt: '2026-12-19T00:00:00.000Z',
            source: 'agent',
          },
        ],
      },
      memoryCalls,
    });
    const events = await collect(
      await runner.start({ ...request(), target: { kind: 'agent', agentId: 'ephemeral-1' } }),
    );
    const snapshot = events.find((event) => event.type === 'memory.snapshot');
    expect(memoryCalls[0]?.scope).toEqual({
      orgId: ORG_ID,
      agentName: 'Eval Lab Ephemeral',
      threadId: THREAD_ID,
    });
    expect(snapshot?.type === 'memory.snapshot' ? snapshot.facts : []).toEqual([
      { text: 'ephemeral memory', scope: 'long' },
    ]);
    expect(JSON.stringify(events)).not.toContain('source memory');
  });

  test('records an explicit notice and emits no snapshot when memory cannot be read', async () => {
    const runner = runnerOf({
      eventsByRun: { [RUN_1]: [{ type: 'done', text: 'ok' }] },
      threadEvents: [],
      workStates: [work()],
      memoryError: new Error('memory unavailable'),
    });
    const events = await collect(await runner.start(request()));
    expect(events.some((event) => event.type === 'memory.snapshot')).toBe(false);
    expect(events).toContainEqual({
      type: 'run.notice',
      code: 'memory_snapshot_failed',
      message: 'memory snapshot failed: memory unavailable',
    });
    expect(events.at(-1)).toEqual({ type: 'run.completed', finalText: 'ok' });
  });
});
