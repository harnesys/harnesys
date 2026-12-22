import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import {
  LocalExecutorPort,
  type ThreadWorkState,
} from '../../domain/thread/local-executor.port.ts';
import { WorkflowAgentStepRunner } from './agent-step-runner.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';
const RUN_ID = 'run-1';
const FOLLOW_UP_ID = 'run-2';
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' }, final: { type: 'boolean' } },
  required: ['ok'],
};

function work(overrides: Partial<ThreadWorkState> = {}): ThreadWorkState {
  return {
    activeRunId: null,
    runningSubagents: 0,
    runningBackgroundJobs: 0,
    queuedMessages: 0,
    pendingReports: 0,
    ...overrides,
  };
}

function usageEvent(promptTokens: number, generatedTokens: number): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'test', promptTokens, generatedTokens },
    costUsd: 0.01,
  } as SessionEvent;
}

function completed(text: string): SessionEvent {
  return { type: 'run.completed', text } as SessionEvent;
}

function userEvent(runId: string, text: string): SessionEvent {
  return { type: 'user', text, runId } as SessionEvent;
}

function fixture() {
  const runs = new Map<string, Record<string, unknown>>();
  const events = new Map<string, SessionEvent[]>();
  const cancelled: string[] = [];
  let workState = work();
  const activeOf = (threadId: string) => {
    for (const rec of runs.values()) {
      if (
        rec.threadId === threadId &&
        (rec.status === 'queued' ||
          rec.status === 'running' ||
          rec.status === 'waiting' ||
          rec.status === 'needs_input')
      ) {
        return rec as { runId: string };
      }
    }
    return null;
  };
  const executor = Object.assign(Object.create(LocalExecutorPort.prototype), {
    async lifecycle() {
      return {
        async get(runId: string) {
          return runs.get(runId) ?? null;
        },
        async activeByThread(threadId: string) {
          return activeOf(threadId);
        },
      };
    },
    async events() {
      return {
        async listByRun(runId: string) {
          return events.get(runId) ?? [];
        },
        async listByThread(threadId: string) {
          const out: SessionEvent[] = [];
          for (const [runId, list] of events) {
            if (runs.get(runId)?.threadId !== threadId) {
              continue;
            }
            for (const event of list) {
              out.push({ ...event, runId: event.runId ?? runId } as SessionEvent);
            }
          }
          return out;
        },
      };
    },
    async threadWorkState(_orgId: string, threadId: string) {
      return { ...workState, activeRunId: activeOf(threadId)?.runId ?? null };
    },
    async cancel(_orgId: string, runId: string) {
      cancelled.push(runId);
      return { ok: true };
    },
  }) as LocalExecutorPort;
  const runner = new WorkflowAgentStepRunner({
    executor,
    threads: {} as never,
    members: {} as never,
    actors: {} as never,
    agents: {} as never,
    sendThreadRun: {} as never,
  });
  return {
    runs,
    events,
    runner,
    cancelled,
    setWorkState(next: ThreadWorkState) {
      workState = next;
    },
  };
}

function seedCompleted(f: ReturnType<typeof fixture>, runId: string, list: SessionEvent[]): void {
  f.runs.set(runId, {
    runId,
    threadId: THREAD_ID,
    status: 'completed',
    leaseEpoch: 1,
  });
  f.events.set(runId, list);
}

describe('WorkflowAgentStepRunner background work', () => {
  for (const [name, pending] of [
    ['subagents', { runningSubagents: 1 }],
    ['exit-reporting terminal jobs', { runningBackgroundJobs: 1 }],
    ['pending reports', { pendingReports: 1 }],
    ['queued messages', { queuedMessages: 1 }],
  ] as const) {
    test(`waits for ${name} and validates the final follow-up run`, async () => {
      const f = fixture();
      seedCompleted(f, RUN_ID, [usageEvent(100, 20), completed('{"ok":true}')]);
      f.setWorkState(work(pending));
      let state = await f.runner.inspect({
        orgId: ORG_ID,
        runId: RUN_ID,
        threadId: THREAD_ID,
        outputSchema: OUTPUT_SCHEMA,
      });
      expect(state).toMatchObject({
        status: 'running',
        usage: { modelCalls: 1, inputTokens: 100, outputTokens: 20 },
      });

      seedCompleted(f, FOLLOW_UP_ID, [
        userEvent(FOLLOW_UP_ID, 'background work settled'),
        usageEvent(50, 10),
        completed('{"ok":true,"final":true}'),
      ]);
      f.setWorkState(work());
      state = await f.runner.inspect({
        orgId: ORG_ID,
        runId: RUN_ID,
        threadId: THREAD_ID,
        outputSchema: OUTPUT_SCHEMA,
      });
      expect(state).toMatchObject({
        status: 'completed',
        output: { ok: true, final: true },
        usage: { modelCalls: 2, inputTokens: 150, outputTokens: 30 },
      });
    });
  }

  test('waits while the follow-up run is still active', async () => {
    const f = fixture();
    seedCompleted(f, RUN_ID, [usageEvent(10, 5), completed('{"ok":true}')]);
    f.runs.set(FOLLOW_UP_ID, {
      runId: FOLLOW_UP_ID,
      threadId: THREAD_ID,
      status: 'running',
      leaseEpoch: 1,
    });
    f.events.set(FOLLOW_UP_ID, [userEvent(FOLLOW_UP_ID, 'child report')]);
    const state = await f.runner.inspect({
      orgId: ORG_ID,
      runId: RUN_ID,
      threadId: THREAD_ID,
      outputSchema: OUTPUT_SCHEMA,
    });
    expect(state).toMatchObject({ status: 'running', runId: FOLLOW_UP_ID });
  });

  test('cancels the active follow-up run instead of the settled initial run', async () => {
    const f = fixture();
    seedCompleted(f, RUN_ID, [completed('{"ok":true}')]);
    f.runs.set(FOLLOW_UP_ID, {
      runId: FOLLOW_UP_ID,
      threadId: THREAD_ID,
      status: 'running',
      leaseEpoch: 1,
    });
    await expect(
      f.runner.cancel({ orgId: ORG_ID, runId: RUN_ID, threadId: THREAD_ID }),
    ).resolves.toBe(true);
    expect(f.cancelled).toEqual([FOLLOW_UP_ID]);
  });
});
