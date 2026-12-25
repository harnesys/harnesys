import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { AgentStepAdmissionPort } from '../../domain/fleet/agent-step-admission.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  type ThreadInsert,
  type ThreadMemberInsert,
  type ThreadMemberRecord,
  type ThreadRecord,
  toThreadRecord,
} from '../../domain/thread/thread.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  WorkflowAgentStepRunner,
  workflowAgentStepRunIdOf,
  workflowAgentStepThreadIdOf,
} from './agent-step-runner.ts';

const REQUEST = {
  orgId: 'org-1',
  workflowRunId: 'wf-run-1',
  stepPathKey: 'root/agent:verify',
  attempt: 1,
  agentId: 'agent-1',
  prompt: 'verify the files',
  outputSchema: {
    type: 'object',
    properties: { ok: { type: 'boolean' } },
    required: ['ok'],
  },
  capabilities: {
    tools: ['read_file'],
    disabledTools: ['shell'],
    permissions: { 'tool:read_file': 'allow' as const },
  },
};

function setup() {
  const threads = new Map<string, ThreadRecord>();
  const members: Array<{ threadId: string; actorId: string }> = [];
  const runs = new Map<string, Record<string, unknown>>();
  const events = new Map<string, SessionEvent[]>();
  const sent: Array<Record<string, unknown>> = [];
  const cancelled: string[] = [];
  const threadRepo = {
    async findById(_orgId: string, id: string) {
      return threads.get(id);
    },
    async insert(rec: ThreadInsert) {
      const thread = toThreadRecord(rec);
      threads.set(thread.id, thread);
      return thread;
    },
  } as ThreadRepositoryPort;
  const memberRepo = {
    async ensure(rec: ThreadMemberInsert): Promise<ThreadMemberRecord> {
      members.push({ threadId: rec.threadId, actorId: rec.actorId });
      return rec;
    },
  } as ThreadMemberRepositoryPort;
  const actor: ActorRecord = {
    id: 'actor-agent-1',
    orgId: 'org-1',
    kind: 'agent',
    refId: 'agent-1',
    displayName: 'Verifier',
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const actors = {
    async findByRef(
      _orgId: string,
      _kind: 'user' | 'agent',
      _refId: string,
    ): Promise<ActorRecord | null> {
      return actor;
    },
  } as ActorDirectoryPort;
  const agents = {
    async findById(_orgId: string, id: string) {
      return id === 'agent-1'
        ? {
            id: 'agent-1',
            name: 'Verifier',
            config: {},
            budgetUsdDaily: null as number | null,
          }
        : undefined;
    },
  } as AgentRegistryPort;
  const activeRunOfThread = (threadId: string) => {
    for (const rec of runs.values()) {
      if (
        rec.threadId === threadId &&
        (rec.status === 'queued' ||
          rec.status === 'running' ||
          rec.status === 'waiting' ||
          rec.status === 'needs_input')
      ) {
        return rec as { runId: string; threadId: string; status: string };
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
          return activeRunOfThread(threadId);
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
    async cancel(_orgId: string, runId: string) {
      cancelled.push(runId);
      return { ok: true };
    },
  }) as LocalExecutorPort;
  const sendThreadRun = {
    async executeWithDeferral(request: Record<string, unknown>) {
      sent.push(request);
      const runId = request.runId as string;
      runs.set(runId, {
        runId,
        threadId: request.threadId,
        status: 'queued',
        leaseEpoch: 1,
      });
      return {
        accepted: { status: 'queued', runId, threadId: request.threadId },
        deferral: null,
      };
    },
  };
  return {
    threads,
    members,
    runs,
    events,
    sent,
    cancelled,
    threadRepo,
    memberRepo,
    actors,
    agents,
    executor,
    sendThreadRun,
  };
}

describe('WorkflowAgentStepRunner', () => {
  test('starts root-run in a deterministic hidden workflow thread', async () => {
    const f = setup();
    const runner = new WorkflowAgentStepRunner({
      threads: f.threadRepo,
      members: f.memberRepo,
      actors: f.actors,
      agents: f.agents,
      executor: f.executor,
      sendThreadRun: f.sendThreadRun as never,
    });
    const outcome = await runner.start(REQUEST);
    const expectedThread = workflowAgentStepThreadIdOf(REQUEST);
    const expectedRun = workflowAgentStepRunIdOf(REQUEST);
    expect(outcome.threadId).toBe(expectedThread);
    expect(outcome.runId).toBe(expectedRun);
    expect(outcome.state.status).toBe('queued');
    const thread = f.threads.get(expectedThread);
    expect(thread?.kind as string).toBe('workflow');
    expect(thread?.visibility).toBe('members');
    expect(thread?.metadata.workflowStep).toMatchObject({
      tools: ['read_file'],
      disabledTools: ['shell'],
      permissions: { 'tool:read_file': 'allow' as const },
    });
    expect(f.members).toEqual([
      expect.objectContaining({ threadId: expectedThread, actorId: 'actor-agent-1' }),
    ]);
    expect(f.sent[0]).toMatchObject({
      orgId: 'org-1',
      threadId: expectedThread,
      runId: expectedRun,
      body: {
        agentId: 'agent-1',
        origin: 'workflow',
        text: expect.stringContaining('verify the files'),
      },
    });
  });

  test('denies before creating a thread when admission rejects the step', async () => {
    const f = setup();
    const admission = {
      async admit() {
        return {
          kind: 'denied',
          code: 'org_daily_budget_exceeded',
          message: 'org budget hit',
        };
      },
    } as AgentStepAdmissionPort;
    const runner = new WorkflowAgentStepRunner({
      threads: f.threadRepo,
      members: f.memberRepo,
      actors: f.actors,
      agents: f.agents,
      executor: f.executor,
      sendThreadRun: f.sendThreadRun as never,
      admission,
    });
    const outcome = await runner.start({ ...REQUEST, attempt: 2 });
    expect(outcome.state).toMatchObject({
      status: 'failed',
      error: { code: 'org_daily_budget_exceeded', message: 'org budget hit' },
    });
    expect(f.threads.size).toBe(0);
    expect(f.sent).toHaveLength(0);
  });

  test('inspect validates structured output and preserves cache usage', async () => {
    const f = setup();
    const runId = workflowAgentStepRunIdOf(REQUEST);
    const threadId = workflowAgentStepThreadIdOf(REQUEST);
    f.runs.set(runId, { runId, threadId, status: 'completed', leaseEpoch: 1 });
    f.events.set(runId, [
      {
        type: 'model.usage',
        usage: {
          model: 'test',
          promptTokens: 100,
          generatedTokens: 20,
          cacheReadTokens: 30,
          cacheWriteTokens: 5,
        },
        costUsd: 0.25,
      } as SessionEvent,
      { type: 'run.completed', text: '{"ok":true}' } as SessionEvent,
    ]);
    const runner = new WorkflowAgentStepRunner({
      threads: f.threadRepo,
      members: f.memberRepo,
      actors: f.actors,
      agents: f.agents,
      executor: f.executor,
      sendThreadRun: f.sendThreadRun as never,
    });
    const state = await runner.inspect({
      orgId: 'org-1',
      runId,
      outputSchema: REQUEST.outputSchema,
    });
    expect(state).toMatchObject({
      status: 'completed',
      output: { ok: true },
      structured: { ok: true },
      usage: {
        modelCalls: 1,
        inputTokens: 100,
        outputTokens: 20,
        cacheReadTokens: 30,
        cacheWriteTokens: 5,
        costUsd: 0.25,
      },
    });
  });

  test('inspect fails invalid structured output instead of accepting it', async () => {
    const f = setup();
    const runId = workflowAgentStepRunIdOf(REQUEST);
    f.runs.set(runId, {
      runId,
      threadId: workflowAgentStepThreadIdOf(REQUEST),
      status: 'completed',
      leaseEpoch: 1,
    });
    f.events.set(runId, [{ type: 'run.completed', text: '{"ok":"yes"}' } as SessionEvent]);
    const runner = new WorkflowAgentStepRunner({
      threads: f.threadRepo,
      members: f.memberRepo,
      actors: f.actors,
      agents: f.agents,
      executor: f.executor,
      sendThreadRun: f.sendThreadRun as never,
    });
    const state = await runner.inspect({
      orgId: 'org-1',
      runId,
      outputSchema: REQUEST.outputSchema,
    });
    expect(state).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_structured_output' },
    });
  });

  test('cancel uses the lifecycle guard and cancels active runs', async () => {
    const f = setup();
    const runId = workflowAgentStepRunIdOf(REQUEST);
    f.runs.set(runId, {
      runId,
      threadId: workflowAgentStepThreadIdOf(REQUEST),
      status: 'running',
      leaseEpoch: 1,
    });
    const runner = new WorkflowAgentStepRunner({
      threads: f.threadRepo,
      members: f.memberRepo,
      actors: f.actors,
      agents: f.agents,
      executor: f.executor,
      sendThreadRun: f.sendThreadRun as never,
    });
    await expect(
      runner.cancel({ orgId: 'org-1', runId, threadId: workflowAgentStepThreadIdOf(REQUEST) }),
    ).resolves.toBe(true);
    expect(f.cancelled).toEqual([runId]);
  });
});
