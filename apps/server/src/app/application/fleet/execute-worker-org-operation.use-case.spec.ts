import { afterEach, describe, expect, test } from 'bun:test';
import type { WorkerOrgOperation } from '@harnesys/contracts';
import { setIssueToolsDeps } from '../../infra/runtime/packs/issue-tools.holder.ts';
import { ExecuteWorkerOrgOperationUseCase } from './execute-worker-org-operation.use-case.ts';

const ORG = 'org-1';
const RUN = '11111111-1111-4111-8111-111111111111';
const OP = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-03T00:00:00.000Z';
const FUTURE = '2030-01-01T00:00:00.000Z';

interface Captured {
  createBodies: unknown[];
  assignBodies: unknown[];
  escalateBodies: unknown[];
  redispatchRequests: { actorAgentId?: string | null; body: unknown }[];
  verdictRequests: unknown[];
}

function build(captured: Captured): ExecuteWorkerOrgOperationUseCase {
  setIssueToolsDeps({
    createIssue: {
      execute: async (request: { body: unknown }) => {
        captured.createBodies.push(request.body);
        const body = request.body as { assigneeActorId?: string | null };
        const actorId = body.assigneeActorId ?? 'actor-agent-1';
        return {
          issue: {
            id: 'issue-1',
            assigneeActorId: actorId,
            assigneeKind: actorId.includes('user') ? 'user' : 'agent',
            assigneeAgentId: actorId.includes('user') ? null : 'agent-1',
          },
        };
      },
    },
    redispatchIssue: {
      execute: async (request: { actorAgentId?: string | null; body: unknown }) => {
        captured.redispatchRequests.push({
          actorAgentId: request.actorAgentId,
          body: request.body,
        });
        return { issue: { id: 'issue-1' }, outcome: 'fired', retryAt: null, message: null };
      },
    },
    assignIssue: {
      execute: async (request: { body: unknown }) => {
        captured.assignBodies.push(request.body);
        return {
          issue: {
            id: 'issue-1',
            assigneeActorId: 'actor-user-1',
            assigneeKind: 'user',
            assigneeAgentId: null,
          },
        };
      },
    },
    escalateIssue: {
      execute: async (request: { body: unknown }) => {
        captured.escalateBodies.push(request.body);
        return {
          preview: { issueId: 'issue-1', targets: [], options: [] },
          event: { id: 'event-1', state: 'done' },
          skipped: [{ id: 'event-0', state: 'skipped' }],
        };
      },
    },
    recordIssueVerdict: {
      execute: async (request: unknown) => {
        captured.verdictRequests.push(request);
        return {
          issueId: 'issue-1',
          runId: RUN,
          verdict: 'approved',
          recordedAt: NOW,
          notePosted: false,
        };
      },
    },
  } as never);
  return new ExecuteWorkerOrgOperationUseCase(
    {
      findByTokenHash: async (_orgId: string, tokenHash: string) =>
        tokenHash.length > 0
          ? {
              id: 'node-1',
              name: 'node',
              role: 'worker',
              tokenHash,
              lastSeenAt: NOW,
              status: 'online',
              enrolledAt: NOW,
              diskFreeBytes: null,
              diskTotalBytes: null,
              dockerAvailable: null,
              osSandboxAvailable: null,
            }
          : null,
    } as never,
    {
      findByRun: async () => ({
        runId: RUN,
        nodeId: 'node-1',
        leaseEpoch: 1,
        leaseUntil: FUTURE,
        token: 'claim',
        doneAt: null,
      }),
    } as never,
    {
      find: async () => null,
      save: async (_orgId: string, _runId: string, _opId: string, result: unknown) => result,
    } as never,
    {
      lifecycle: async () => ({
        get: async () => ({ runId: RUN, threadId: 'thread-1', agentId: 'agent-1' }),
      }),
    } as never,
    {
      findByRef: async (_orgId: string, kind: string, refId: string) => {
        if (kind === 'agent' && refId === 'agent-1') {
          return { id: 'actor-agent-1', kind: 'agent', refId: 'agent-1' };
        }
        if (kind === 'user' && refId === 'user-1') {
          return { id: 'actor-user-1', kind: 'user', refId: 'user-1' };
        }
        return null;
      },
    } as never,
  );
}

function operation(operation: WorkerOrgOperation) {
  return {
    orgId: ORG,
    bearerToken: 'node-token',
    body: { runId: RUN, operationId: OP, operation },
  };
}

afterEach(() => {
  setIssueToolsDeps(undefined as never);
});

describe('ExecuteWorkerOrgOperationUseCase assignment compatibility', () => {
  test('translates an old-shape issue.create assigneeAgentId to an actor target', async () => {
    const captured: Captured = {
      createBodies: [],
      assignBodies: [],
      escalateBodies: [],
      redispatchRequests: [],
      verdictRequests: [],
    };
    await build(captured).execute(
      operation({
        kind: 'issue.create',
        body: {
          boardId: '33333333-3333-4333-8333-333333333333',
          title: 'Old worker',
          assigneeAgentId: 'agent-1',
        },
      }),
    );
    expect(captured.createBodies).toHaveLength(1);
    expect(captured.createBodies[0]).toMatchObject({ assigneeActorId: 'actor-agent-1' });
    expect(
      (captured.createBodies[0] as { assigneeAgentId?: string }).assigneeAgentId,
    ).toBeUndefined();
  });

  test('keeps the canonical actor shape and dispatches issue.assign', async () => {
    const captured: Captured = {
      createBodies: [],
      assignBodies: [],
      escalateBodies: [],
      redispatchRequests: [],
      verdictRequests: [],
    };
    const useCase = build(captured);
    const created = await useCase.execute(
      operation({
        kind: 'issue.create',
        body: {
          boardId: '33333333-3333-4333-8333-333333333333',
          title: 'New worker',
          assigneeActorId: 'actor-user-1',
        },
      }),
    );
    expect(created.result).toMatchObject({
      issue: { assigneeKind: 'user', assigneeAgentId: null },
    });
    const assigned = await useCase.execute(
      operation({
        kind: 'issue.assign',
        issueId: '44444444-4444-4444-8444-444444444444',
        body: {
          target: { kind: 'actor', actorId: 'actor-user-1' },
          stopActiveRun: true,
        },
      }),
    );
    expect(captured.assignBodies[0]).toMatchObject({
      target: { kind: 'actor', actorId: 'actor-user-1' },
      stopActiveRun: true,
    });
    expect(assigned.result).toMatchObject({
      issue: { assigneeActorId: 'actor-user-1' },
    });
  });

  test('dispatches issue.escalate as a write and returns skipped events', async () => {
    const captured: Captured = {
      createBodies: [],
      assignBodies: [],
      escalateBodies: [],
      redispatchRequests: [],
      verdictRequests: [],
    };
    const result = await build(captured).execute(
      operation({
        kind: 'issue.escalate',
        issueId: '44444444-4444-4444-8444-444444444444',
        body: { confirm: true, advance: true },
      }),
    );
    expect(captured.escalateBodies).toEqual([{ confirm: true, advance: true }]);
    expect(result.result).toEqual({
      preview: { issueId: 'issue-1', targets: [], options: [] },
      event: { id: 'event-1', state: 'done' },
      skipped: [{ id: 'event-0', state: 'skipped' }],
    });
  });

  test('dispatches issue.verdict with the lease-validated run and the acting agent', async () => {
    const captured: Captured = {
      createBodies: [],
      assignBodies: [],
      escalateBodies: [],
      redispatchRequests: [],
      verdictRequests: [],
    };
    const issueId = '44444444-4444-4444-8444-444444444444';
    const body = { issueId, verdict: 'approved' };
    const result = await build(captured).execute(
      operation({ kind: 'issue.verdict', issueId, body }),
    );
    expect(captured.verdictRequests).toEqual([
      { orgId: ORG, issueId, runId: RUN, actorAgentId: 'agent-1', body },
    ]);
    expect(result.result).toMatchObject({ issueId: 'issue-1', runId: RUN, verdict: 'approved' });
  });

  test('dispatches issue.redispatch with the worker run acting agent', async () => {
    const captured: Captured = {
      createBodies: [],
      assignBodies: [],
      escalateBodies: [],
      redispatchRequests: [],
      verdictRequests: [],
    };
    await build(captured).execute(
      operation({
        kind: 'issue.redispatch',
        issueId: '44444444-4444-4444-8444-444444444444',
        agentId: '55555555-5555-4555-8555-555555555555',
      }),
    );
    expect(captured.redispatchRequests).toEqual([
      { actorAgentId: 'agent-1', body: { agentId: '55555555-5555-4555-8555-555555555555' } },
    ]);
  });
});
