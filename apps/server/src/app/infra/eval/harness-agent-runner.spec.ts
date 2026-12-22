import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { CancelRunUseCase } from '../../application/threads/cancel-run.use-case.ts';
import { CreateThreadUseCase } from '../../application/threads/create-thread.use-case.ts';
import { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import { StreamRunEventsUseCase } from '../../application/threads/stream-run-events.use-case.ts';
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

interface HarnessOptions {
  readonly eventsByRun: Record<string, SessionEvent[]>;
  readonly threadEvents: SessionEvent[];
  readonly workStates: ThreadWorkState[];
  readonly cancelCalls?: Array<{ orgId: string; threadId: string; runId: string }>;
}

function runnerOf(options: HarnessOptions): HarnessAgentRunner {
  let workIndex = 0;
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
    execute: async () => ({ id: THREAD_ID }),
  }) as CreateThreadUseCase;
  const sendThreadRun = Object.assign(Object.create(SendThreadRunUseCase.prototype), {
    execute: async () => ({ status: 'queued', runId: RUN_1, threadId: THREAD_ID }),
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
    expect(events).toEqual([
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
    expect(events).toEqual([{ type: 'run.completed', finalText: 'job exit handled' }]);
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
    expect(events).toEqual([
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
    expect(events).toEqual([{ type: 'run.failed', code: 'agent_error', message: 'boom' }]);
  });
});
