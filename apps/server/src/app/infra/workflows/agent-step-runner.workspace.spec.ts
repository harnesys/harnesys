import { describe, expect, test } from 'bun:test';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  type ThreadInsert,
  type ThreadRecord,
  toThreadRecord,
} from '../../domain/thread/thread.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { WorkflowAgentStepRunner } from './agent-step-runner.ts';

const REQUEST = {
  orgId: 'org-1',
  workflowRunId: 'wf-run-1',
  stepPathKey: 'root/agent:verify',
  attempt: 1,
  agentId: 'agent-1',
  prompt: 'check workspace',
  workspaceRef: {
    kind: 'source' as const,
    sourceId: '1353ed83-093b-415c-907d-a50c31855829',
  },
};

describe('WorkflowAgentStepRunner workspace', () => {
  test('stores workspace on the hidden thread and does not override it with a run-layer ref', async () => {
    const threads = new Map<string, ThreadRecord>();
    const sent: Array<Record<string, unknown>> = [];
    const actor = {
      id: 'actor-1',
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
    } as ActorRecord;
    const actors = Object.assign(Object.create(ActorDirectoryPort.prototype), {
      async findByRef() {
        return actor;
      },
    }) as ActorDirectoryPort;
    const runner = new WorkflowAgentStepRunner({
      threads: {
        async findById(_orgId: string, id: string) {
          return threads.get(id);
        },
        async insert(rec: ThreadInsert) {
          const thread = toThreadRecord(rec);
          threads.set(thread.id, thread);
          return thread;
        },
      } as ThreadRepositoryPort,
      members: {
        async ensure(rec) {
          return rec;
        },
      } as ThreadMemberRepositoryPort,
      actors,
      agents: {
        async findById(_orgId: string, id: string) {
          return id === 'agent-1'
            ? { id: 'agent-1', name: 'Verifier', config: {}, budgetUsdDaily: null }
            : undefined;
        },
      } as AgentRegistryPort,
      executor: Object.assign(Object.create(LocalExecutorPort.prototype), {
        async lifecycle() {
          return {
            async get() {
              return null;
            },
          };
        },
      }) as LocalExecutorPort,
      sendThreadRun: {
        async executeWithDeferral(request: Record<string, unknown>) {
          sent.push(request);
          const runId = request.runId as string;
          return {
            accepted: { status: 'queued', runId, threadId: request.threadId },
            deferral: null,
          };
        },
      } as never,
    });
    const outcome = await runner.start(REQUEST);
    const thread = threads.get(outcome.threadId);
    expect(thread?.workspaceRef).toEqual(REQUEST.workspaceRef);
    const body = sent[0]?.body as { origin?: string; workspaceRef?: unknown } | undefined;
    expect(body?.origin).toBe('workflow');
    expect(body?.workspaceRef).toBeUndefined();
  });
});
