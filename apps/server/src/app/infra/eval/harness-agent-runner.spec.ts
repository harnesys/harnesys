import { describe, expect, test } from 'bun:test';
import type { MemoryRecord, SessionEvent } from 'harnesys';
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

interface MemoryScopeArg {
  orgId: string;
  agentName: string;
  threadId?: string;
}

interface MemoryCall {
  scope: MemoryScopeArg;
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
    list: async (scope: MemoryScopeArg, query: Record<string, unknown>) => {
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

function withoutMemorySnapshots(events: readonly EvalStreamEvent[]): EvalStreamEvent[] {
  return events.filter((event) => event.type !== 'memory.snapshot');
}

describe('HarnessAgentRunner background work', () => {
  test('waits for a background subagent and includes its wake-up run', async () => {
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [
          { type: 'text-delta', text: 'spawned child' },
          { type: 'done', text: 'waiting for child' },
        ],
        [RUN_2]: [
          { type: 'text-delta', text: 'child report handled' },
          { type: 'done', text: 'final answer' },
        ],
      },
      threadEvents: [userEvent(RUN_1, 'do the task'), userEvent(RUN_2, 'child report')],
      workStates: [work({ runningSubagents: 1 }), work(), work()],
    });
    const events = await collect(await runner.start(request()));
    expect(withoutMemorySnapshots(events)).toEqual([
      { type: 'text.delta', text: 'spawned child' },
      { type: 'text.delta', text: 'child report handled' },
      { type: 'run.completed', finalText: 'final answer' },
    ]);
  });

  test('waits for a background terminal job and picks up a fast follow-up run', async () => {
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [{ type: 'done', text: 'started background job' }],
        [RUN_2]: [{ type: 'done', text: 'job exit handled' }],
      },
      threadEvents: [userEvent(RUN_1, 'do the task'), userEvent(RUN_2, 'terminal exit')],
      workStates: [work({ runningBackgroundJobs: 1 }), work(), work()],
    });
    const events = await collect(await runner.start(request()));
    expect(withoutMemorySnapshots(events)).toEqual([
      { type: 'run.completed', finalText: 'job exit handled' },
    ]);
  });

  test('still completes immediately when no background work is pending', async () => {
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [
          { type: 'text-delta', text: 'answer' },
          { type: 'done', text: 'done' },
        ],
      },
      threadEvents: [userEvent(RUN_1, 'do the task')],
      workStates: [work()],
    });
    const events = await collect(await runner.start(request()));
    expect(withoutMemorySnapshots(events)).toEqual([
      { type: 'text.delta', text: 'answer' },
      { type: 'run.completed', finalText: 'done' },
    ]);
  });

  test('does not wait when the run already failed', async () => {
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [{ type: 'error', code: 'agent_error', message: 'boom' }],
      },
      threadEvents: [userEvent(RUN_1, 'do the task')],
      workStates: [work({ runningSubagents: 1 })],
    });
    const events = await collect(await runner.start(request()));
    expect(withoutMemorySnapshots(events)).toEqual([
      { type: 'run.failed', code: 'agent_error', message: 'boom' },
    ]);
  });
});

describe('HarnessAgentRunner multi-turn cases', () => {
  test('runs turns sequentially in one thread and emits only the final terminal event', async () => {
    const sendCalls: Array<{ threadId: string; text: string }> = [];
    const createThreadCalls = { count: 0 };
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [
          { type: 'text-delta', text: 'turn one' },
          { type: 'done', text: 'first answer' },
        ],
        [RUN_2]: [
          { type: 'text-delta', text: 'turn two' },
          { type: 'done', text: 'final answer' },
        ],
      },
      threadEvents: [],
      workStates: [work(), work()],
      sendRunIds: [RUN_1, RUN_2],
      sendCalls,
      createThreadCalls,
      trackSentThreadEvents: true,
    });
    const events = await collect(
      await runner.start({
        ...request(),
        prompt: 'first prompt\n\nsecond prompt',
        turns: [
          { role: 'user', text: 'first prompt' },
          { role: 'user', text: 'second prompt' },
        ],
      }),
    );
    expect(createThreadCalls.count).toBe(1);
    expect(sendCalls).toEqual([
      { threadId: THREAD_ID, text: 'first prompt' },
      { threadId: THREAD_ID, text: 'second prompt' },
    ]);
    expect(withoutMemorySnapshots(events)).toEqual([
      { type: 'text.delta', text: 'turn one' },
      { type: 'text.delta', text: 'turn two' },
      { type: 'run.completed', finalText: 'final answer' },
    ]);
  });

  test('stops remaining turns when an intermediate turn fails', async () => {
    const sendCalls: Array<{ threadId: string; text: string }> = [];
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [{ type: 'error', code: 'agent_error', message: 'first turn failed' }],
      },
      threadEvents: [],
      workStates: [work()],
      sendRunIds: [RUN_1, RUN_2],
      sendCalls,
      trackSentThreadEvents: true,
    });
    const events = await collect(
      await runner.start({
        ...request(),
        prompt: 'first prompt\n\nsecond prompt',
        turns: [
          { role: 'user', text: 'first prompt' },
          { role: 'user', text: 'second prompt' },
        ],
      }),
    );
    expect(sendCalls).toHaveLength(1);
    expect(withoutMemorySnapshots(events)).toEqual([
      { type: 'run.failed', code: 'agent_error', message: 'first turn failed' },
    ]);
  });

  test('legacy single-prompt requests without turns send the prompt once', async () => {
    const sendCalls: Array<{ threadId: string; text: string }> = [];
    const runner = runnerOf({
      eventsByRun: {
        [RUN_1]: [{ type: 'done', text: 'legacy answer' }],
      },
      threadEvents: [],
      workStates: [work()],
      sendCalls,
      trackSentThreadEvents: true,
    });
    const events = await collect(await runner.start(request()));
    expect(sendCalls).toEqual([{ threadId: THREAD_ID, text: 'do the task' }]);
    expect(withoutMemorySnapshots(events)).toEqual([
      { type: 'run.completed', finalText: 'legacy answer' },
    ]);
  });
});
