import { describe, expect, test } from 'bun:test';
import type { AgentNode } from '@harnesys/contracts';
import type { SessionEvent } from 'harnesys';
import { timeoutOutcome } from '../../application/workflows/runs/workflow-agent-timeout.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { WorkflowAgentStepRunner } from './agent-step-runner.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';
const RUN_ID = 'run-1';
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
};
const AGENT_NODE = {
  id: 'work',
  type: 'agent',
  agentId: 'agent-1',
  prompt: 'work',
  timeoutMs: 10_000,
} as AgentNode;
const EMPTY_WORK = {
  activeRunId: null,
  runningSubagents: 0,
  runningBackgroundJobs: 0,
  queuedMessages: 0,
  pendingReports: 0,
};
const CALLERS = {
  threads: {} as never,
  members: {} as never,
  actors: {} as never,
  agents: {} as never,
  sendThreadRun: {} as never,
};

function fixture() {
  const runs = new Map<string, Record<string, unknown>>();
  const events = new Map<string, SessionEvent[]>();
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
    async threadWorkState() {
      return { ...EMPTY_WORK, activeRunId: activeOf(THREAD_ID)?.runId ?? null };
    },
    async cancel() {
      return { ok: true };
    },
  }) as LocalExecutorPort;
  const runner = new WorkflowAgentStepRunner({ ...CALLERS, executor });
  return { runs, events, runner };
}

function timeoutContext(startedAt: string, nowMs: number) {
  const attempt = {
    attempt: 1,
    startedAt,
    childRunId: RUN_ID,
    childThreadId: THREAD_ID,
  };
  const session = {
    run: { orgId: ORG_ID },
    listAttempts: async () => [attempt],
  };
  return {
    session,
    step: { id: 'step-1', pathKey: 'root/agent:work' },
    attempt,
    pathKey: 'root/agent:work',
    nowMs: () => nowMs,
  };
}

function cancellingRunner(f: ReturnType<typeof fixture>, cancelled: string[], cancelledAt: string) {
  return {
    inspect: (input: { orgId: string; runId: string; threadId?: string }) =>
      f.runner.inspect(input),
    cancel: async (input: { orgId: string; runId: string; threadId: string; reason?: string }) => {
      cancelled.push(input.runId);
      const record = f.runs.get(input.runId);
      if (record !== undefined) {
        record.status = 'cancelled';
        record.updatedAt = cancelledAt;
      }
      f.events
        .get(input.runId)
        ?.push({ type: 'run.cancelled', reason: input.reason } as SessionEvent);
      return true;
    },
  };
}

describe('WorkflowAgentStepRunner timeout usage', () => {
  test('inspect exposes completedAt and usage for a child run finished after the deadline', async () => {
    const f = fixture();
    const startedAt = '2026-01-01T00:00:00.000Z';
    const completedAt = '2026-01-01T00:00:11.000Z';
    f.runs.set(RUN_ID, {
      runId: RUN_ID,
      threadId: THREAD_ID,
      status: 'completed',
      leaseEpoch: 1,
      startedAt,
      updatedAt: completedAt,
    });
    f.events.set(RUN_ID, [
      {
        type: 'model.usage',
        usage: { model: 'test', promptTokens: 20, generatedTokens: 10 },
        costUsd: 0.5,
      } as SessionEvent,
      { type: 'run.completed', text: '{"ok":true}' } as SessionEvent,
    ]);
    const state = await f.runner.inspect({
      orgId: ORG_ID,
      runId: RUN_ID,
      threadId: THREAD_ID,
      outputSchema: OUTPUT_SCHEMA,
    });
    expect(state).toMatchObject({
      status: 'completed',
      startedAt,
      completedAt,
      usage: {
        modelCalls: 1,
        inputTokens: 20,
        outputTokens: 10,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: 0.5,
      },
    });
    const outcome = await timeoutOutcome(
      timeoutContext(startedAt, Date.parse(completedAt)) as never,
      AGENT_NODE,
      state,
      10_000,
      { agents: {} as never, stepRunner: f.runner as never },
    );
    expect(outcome).toMatchObject({
      kind: 'failed',
      failureKind: 'timeout',
      error: { code: 'agent_failed', details: { timeoutMs: 10_000 } },
      usage: { costUsd: 0.5, tokens: 30 },
    });
  });

  test('cancelling a running child keeps recorded usage and zero usage is correct without completed calls', async () => {
    const startedAt = '2026-01-01T00:00:00.000Z';
    const cancelledAt = '2026-01-01T00:00:10.000Z';
    const f = fixture();
    f.runs.set(RUN_ID, {
      runId: RUN_ID,
      threadId: THREAD_ID,
      status: 'running',
      leaseEpoch: 1,
      startedAt,
      updatedAt: startedAt,
    });
    f.events.set(RUN_ID, [
      {
        type: 'model.usage',
        usage: { model: 'test', promptTokens: 40, generatedTokens: 10 },
        costUsd: 0.75,
      } as SessionEvent,
    ]);
    const running = await f.runner.inspect({
      orgId: ORG_ID,
      runId: RUN_ID,
      threadId: THREAD_ID,
    });
    expect(running).toMatchObject({
      status: 'running',
      usage: { modelCalls: 1, inputTokens: 40, outputTokens: 10, costUsd: 0.75 },
    });
    const cancelled: string[] = [];
    const outcome = await timeoutOutcome(
      timeoutContext(startedAt, Date.parse(cancelledAt)) as never,
      AGENT_NODE,
      running,
      10_000,
      {
        agents: {} as never,
        stepRunner: cancellingRunner(f, cancelled, cancelledAt) as never,
      },
    );
    expect(cancelled).toEqual([RUN_ID]);
    expect(outcome).toMatchObject({
      kind: 'failed',
      failureKind: 'timeout',
      usage: { costUsd: 0.75, tokens: 50 },
    });

    const empty = fixture();
    empty.runs.set(RUN_ID, {
      runId: RUN_ID,
      threadId: THREAD_ID,
      status: 'running',
      leaseEpoch: 1,
      startedAt,
      updatedAt: startedAt,
    });
    const runningEmpty = await empty.runner.inspect({
      orgId: ORG_ID,
      runId: RUN_ID,
      threadId: THREAD_ID,
    });
    const emptyCancelled: string[] = [];
    const emptyOutcome = await timeoutOutcome(
      timeoutContext(startedAt, Date.parse(cancelledAt)) as never,
      AGENT_NODE,
      runningEmpty,
      10_000,
      {
        agents: {} as never,
        stepRunner: cancellingRunner(empty, emptyCancelled, cancelledAt) as never,
      },
    );
    expect(emptyCancelled).toEqual([RUN_ID]);
    expect(emptyOutcome).toMatchObject({
      kind: 'failed',
      failureKind: 'timeout',
      usage: { costUsd: 0, tokens: 0 },
    });
  });
});
