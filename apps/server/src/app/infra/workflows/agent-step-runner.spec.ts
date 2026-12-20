import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import type { AgentStepAdmissionPort } from '../../domain/fleet/agent-step-admission.port.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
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
  capabilities: { tools: ['read_file'], disabledTools: ['shell'], permissions: { 'fs.read': 'allow' as const } },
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
    async insert(rec: ThreadRecord) {
      threads.set(rec.id, { ...rec } as ThreadRecord);
      return threads.get(rec.id) as ThreadRecord;
    },
  } as unknown as ThreadRepositoryPort;
  const memberRepo = {
    async ensure(rec: { threadId: string; actorId: string }) {
      members.push(rec);
      return rec as never;
    },
  } as unknown as ThreadMemberRepositoryPort;
  const actors = {
    async findByRef() {
      return {
        id: 'actor-agent-1',
        orgId: 'org-1',
        kind: 'agent',
        refId: 'agent-1',
        displayName: 'Verifier',
      };
    },
  } as unknown as ActorDirectoryPort;
  const agents = {
    async findById(_orgId: string, id: string) {
      return id === 'agent-1'
        ? {
            id: 'agent-1',
            name: 'Verifier',
            config: {},
            budgetUsdDaily: null,
          }
        : undefined;
    },
  } as unknown as AgentRegistryPort;
  const executor = {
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
      };
    },
    async cancel(_orgId: string, runId: string) {
      cancelled.push(runId);
      return { ok: true };
    },
  } as unknown as LocalExecutorPort;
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
      permissions: { 'fs.read': 'allow' as const },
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
    const state = await runner.inspect({ orgId: 'org-1', runId, outputSchema: REQUEST.outputSchema });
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
    const state = await runner.inspect({ orgId: 'org-1', runId, outputSchema: REQUEST.outputSchema });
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
