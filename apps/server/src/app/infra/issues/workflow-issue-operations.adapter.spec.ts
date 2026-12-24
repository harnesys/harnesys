import { describe, expect, test } from 'bun:test';
import type { WorkflowIssueOpContext } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { WorkflowIssueOperationsAdapter } from './workflow-issue-operations.adapter.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';

function actor(id: string): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind: 'user',
    refId: `user-${id}`,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function issue(id: string, parts: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id,
    orgId: ORG,
    boardId: 'board-1',
    title: `Issue ${id}`,
    description: '',
    statusKey: 'doing',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...parts,
  };
}

const CONTEXT: WorkflowIssueOpContext = {
  orgId: ORG,
  runId: 'run-1',
  stepPathKey: 'root/issueOp:notify',
  idempotencyKey: 'idem-1',
  initiator: {
    id: 'actor-init',
    kind: 'user',
    displayName: 'Initiator',
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
  },
};

function adapter(options: {
  issues?: Map<string, IssueRecord>;
  notified?: Array<{
    title: string;
    text: string;
    recipientActorIds: string[];
    dedupeKey?: string;
  }>;
  snapshotActors?: ActorRecord[];
  created?: Array<{ boardId: string; title: string; clientKey?: string }>;
}) {
  const issues = options.issues ?? new Map();
  const notified = options.notified ?? [];
  const created = options.created ?? [];
  const snapshot = {
    actors: options.snapshotActors ?? [actor('actor-assignee'), actor('actor-owner')],
    agents: [],
    departments: [],
    memberships: [],
    orgRoleActorIds: { owner: ['actor-owner'], admin: [] },
  };
  return new WorkflowIssueOperationsAdapter(
    {
      findById: async (_orgId: string, id: string) => issues.get(id),
    } as never,
    {
      findById: async () => ({
        id: 'board-1',
        statuses: [
          { key: 'doing', category: 'started' },
          { key: 'done', category: 'finished' },
        ],
      }),
    } as never,
    {
      findById: async () => null,
      findByRef: async () => null,
    } as never,
    {
      one: async (_orgId: string, row: IssueRecord) => ({ id: row.id, title: row.title }),
      many: async () => [],
    } as never,
    {
      snapshot: async () => snapshot,
    } as never,
    {
      notify: async (input: {
        title: string;
        text: string;
        recipientActorIds: string[];
        dedupeKey?: string;
      }) => {
        notified.push({
          title: input.title,
          text: input.text,
          recipientActorIds: [...input.recipientActorIds],
          ...(input.dedupeKey === undefined ? {} : { dedupeKey: input.dedupeKey }),
        });
        return {
          delivered: input.recipientActorIds.length,
          duplicates: 0,
          failed: 0,
          truncated: false,
          orgNotice: false,
        };
      },
    } as never,
    {
      execute: async (request: {
        body: { boardId: string; title: string; clientKey?: string };
      }) => {
        created.push(request.body);
        return {
          issue: { id: `issue-child-${created.length}`, title: request.body.title },
          created: true,
        };
      },
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

describe('WorkflowIssueOperationsAdapter', () => {
  test('create and createMany stamp deterministic idempotency client keys', async () => {
    const created: Array<{ boardId: string; title: string; clientKey?: string }> = [];
    const a = adapter({ created });
    const parent = issue('parent');
    const createdOne = await a.create(CONTEXT, {
      boardId: parent.boardId,
      title: 'Child one',
    });
    expect(createdOne.issue).toMatchObject({ id: 'issue-child-1', title: 'Child one' });
    const many = await a.createMany(CONTEXT, {
      items: [
        { boardId: parent.boardId, title: 'Child A' },
        { boardId: parent.boardId, title: 'Child B', clientKey: 'explicit-key' },
      ],
    });
    expect(many.issues).toHaveLength(2);
    expect(created.map((body) => body.clientKey)).toEqual([
      'idem-1:create',
      'idem-1:createMany:0',
      'explicit-key',
    ]);
  });

  test('wait settles all when every card is closed and returns timeout for an open card', async () => {
    const closed = issue('issue-1', { closedAt: NOW, statusKey: 'done' });
    const open = issue('issue-2', { closedAt: null, statusKey: 'doing' });
    const a = adapter({
      issues: new Map([
        [closed.id, closed],
        [open.id, open],
      ]),
    });
    const allSettled = await a.wait(CONTEXT, {
      issueIds: ['issue-1'],
      mode: 'all',
      until: 'closed',
    });
    expect(allSettled.settled).toBe(true);
    expect(allSettled.reason).toBe('all-settled');
    const singleSettled = await a.wait(CONTEXT, {
      issueId: 'issue-1',
      mode: 'all',
      until: 'closed',
    });
    expect(singleSettled.settled).toBe(true);
    const timedOut = await a.wait(CONTEXT, {
      issueIds: ['issue-1', 'issue-2'],
      mode: 'any',
      until: 'closed',
      timeoutMs: 5,
    });
    // issue-1 is already settled, so any mode resolves immediately.
    expect(timedOut.reason).toBe('any-settled');
    const openOnly = adapter({ issues: new Map([[open.id, open]]) });
    const timeout = await openOnly.wait(CONTEXT, {
      issueIds: ['issue-2'],
      mode: 'all',
      until: 'closed',
      timeoutMs: 5,
    });
    expect(timeout.settled).toBe(false);
    expect(timeout.reason).toBe('timeout');
  });

  test('pollWait returns pending until closed or deadline without blocking', async () => {
    const open = issue('issue-open');
    const issues = new Map([[open.id, open]]);
    const a = adapter({ issues });
    const input = {
      issueId: open.id,
      mode: 'all' as const,
      until: 'closed' as const,
      timeoutMs: 100,
    };
    expect(await a.pollWait(CONTEXT, input, Date.now() + 10_000)).toEqual({ status: 'pending' });
    expect(await a.pollWait(CONTEXT, input, Date.now() - 1)).toMatchObject({
      status: 'ready',
      output: { settled: false, reason: 'timeout' },
    });
    issues.set(open.id, issue('issue-open', { closedAt: NOW, statusKey: 'done' }));
    expect(await a.pollWait(CONTEXT, input, null)).toMatchObject({
      status: 'ready',
      output: { settled: true, reason: 'all-settled' },
    });
  });

  test('notify resolves actor, org-role and initiator targets with a stable dedupe key', async () => {
    const notified: Array<{
      title: string;
      text: string;
      recipientActorIds: string[];
      dedupeKey?: string;
    }> = [];
    const a = adapter({ notified });
    const result = await a.notify(CONTEXT, {
      title: 'Audit finished',
      text: 'Everything passed',
      targets: [
        { kind: 'actor', actorId: 'actor-assignee' },
        { kind: 'org-role', role: 'owner' },
        { kind: 'initiator' },
      ],
    });
    expect(result).toEqual({ notificationIds: [] });
    expect(notified).toHaveLength(1);
    expect(notified[0]?.recipientActorIds.sort()).toEqual([
      'actor-assignee',
      'actor-init',
      'actor-owner',
    ]);
    expect(notified[0]?.dedupeKey).toBe('workflow:issueOp:notify:idem-1');
  });
});
