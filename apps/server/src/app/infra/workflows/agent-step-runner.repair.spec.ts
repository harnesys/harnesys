import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { WorkflowAgentStepRunner, workflowAgentStepRunIdOf } from './agent-step-runner.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
  additionalProperties: false,
};
const REQUEST = {
  orgId: ORG_ID,
  workflowRunId: 'wf-run-1',
  stepPathKey: 'root/agent:verify',
  attempt: 1,
  agentId: 'agent-1',
  prompt: 'verify the files',
  outputSchema: OUTPUT_SCHEMA,
};
const RUN_ID = workflowAgentStepRunIdOf(REQUEST);

interface SentRun {
  runId: string;
  threadId: string;
  body: { text: string; agentId: string; origin: string };
}

function fixture() {
  const runs = new Map<string, Record<string, unknown>>();
  const events = new Map<string, SessionEvent[]>();
  const sent: SentRun[] = [];
  const executor = Object.assign(Object.create(LocalExecutorPort.prototype), {
    async lifecycle() {
      return {
        async get(runId: string) {
          return runs.get(runId) ?? null;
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
  }) as LocalExecutorPort;
  const sendThreadRun = {
    async executeWithDeferral(request: SentRun) {
      sent.push(request);
      return {
        accepted: { status: 'queued', runId: request.runId, threadId: request.threadId },
        deferral: null,
      };
    },
  };
  const runner = new WorkflowAgentStepRunner({
    executor,
    threads: {} as never,
    members: {} as never,
    actors: {} as never,
    agents: {} as never,
    sendThreadRun: sendThreadRun as never,
  });
  return { runs, events, sent, runner };
}

function seedCompleted(f: ReturnType<typeof fixture>, runId: string, list: SessionEvent[]): void {
  f.runs.set(runId, {
    runId,
    threadId: THREAD_ID,
    agentId: 'agent-1',
    status: 'completed',
    leaseEpoch: 1,
  });
  f.events.set(runId, list);
}

function usage(promptTokens: number, generatedTokens: number, costUsd: number): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'test', promptTokens, generatedTokens },
    costUsd,
  } as SessionEvent;
}

describe('WorkflowAgentStepRunner structured output repair', () => {
  test('continues the same hidden thread with a corrective prompt and sums usage', async () => {
    const f = fixture();
    seedCompleted(f, RUN_ID, [
      usage(100, 20, 0.25),
      { type: 'run.completed', text: '{"ok":"yes"}' } as SessionEvent,
    ]);
    const repair = await f.runner.inspect({
      orgId: ORG_ID,
      runId: RUN_ID,
      threadId: THREAD_ID,
      outputSchema: OUTPUT_SCHEMA,
    });
    expect(repair).toMatchObject({ status: 'queued', threadId: THREAD_ID });
    expect(f.sent).toHaveLength(1);
    const sent = f.sent[0];
    if (sent === undefined) {
      throw new Error('expected a repair run');
    }
    expect(sent.threadId).toBe(THREAD_ID);
    expect(sent.runId).toBe(repair.status === 'queued' ? repair.runId : '');
    expect(sent.body.agentId).toBe('agent-1');
    expect(sent.body.origin).toBe('workflow');
    expect(sent.body.text).toContain('[structured-output-repair]');
    expect(sent.body.text).toContain('"ok"');
    expect(sent.body.text).toContain('{"ok":"yes"}');

    seedCompleted(f, sent.runId, [
      { type: 'user', text: sent.body.text, runId: sent.runId } as SessionEvent,
      usage(50, 10, 0.1),
      { type: 'run.completed', text: '{"ok":true}' } as SessionEvent,
    ]);
    const done = await f.runner.inspect({
      orgId: ORG_ID,
      runId: RUN_ID,
      threadId: THREAD_ID,
      outputSchema: OUTPUT_SCHEMA,
    });
    expect(done).toMatchObject({
      status: 'completed',
      output: { ok: true },
      usage: { modelCalls: 2, inputTokens: 150, outputTokens: 30, costUsd: 0.35 },
    });
    expect(f.sent).toHaveLength(1);
  });

  test('stops after five repair attempts with schema_repair_exhausted', async () => {
    const f = fixture();
    seedCompleted(f, RUN_ID, [
      ...Array.from(
        { length: 5 },
        (_, index) =>
          ({
            type: 'user',
            text: `[structured-output-repair] repair ${index + 1}`,
            runId: RUN_ID,
          }) as SessionEvent,
      ),
      { type: 'run.completed', text: '{"ok":"yes"}' } as SessionEvent,
    ]);
    const state = await f.runner.inspect({
      orgId: ORG_ID,
      runId: RUN_ID,
      threadId: THREAD_ID,
      outputSchema: OUTPUT_SCHEMA,
    });
    expect(state).toMatchObject({
      status: 'failed',
      error: { code: 'schema_repair_exhausted', details: { repairAttempts: 5 } },
    });
    expect(f.sent).toHaveLength(0);
  });
});
