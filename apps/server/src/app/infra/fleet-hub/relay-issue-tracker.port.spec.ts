import { describe, expect, test } from 'bun:test';
import type { WorkerOrgOperation } from '@harnesys/contracts';
import type { CapabilityScope, IssueListFilter, IssueRecord } from 'harnesys';
import { OrgIssuePort } from '../runtime/packs/org-issue.port.ts';
import { RelayIssueTrackerPort } from './relay-issue-tracker.port.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function record(over: Partial<IssueRecord> & Pick<IssueRecord, 'id'>): IssueRecord {
  return {
    boardId: 'board-1',
    title: `title-${over.id}`,
    description: '',
    statusKey: 'todo',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assigneeKind: 'none',
    assignee: null,
    dispatch: { kind: 'none' },
    labels: [],
    parentIssueId: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

const ACTOR_REF = {
  id: 'actor-9',
  kind: 'agent' as const,
  displayName: 'Worker',
  handle: 'worker',
  avatar: 'data:image/png;base64,QUJDREVGQUJDREVG',
  color: null,
  status: 'active' as const,
};

const ROWS: IssueRecord[] = [
  record({
    id: 'd',
    title: 'Delta',
    priority: 2,
    createdAt: '2026-01-04T00:00:00.000Z',
    assigneeKind: 'agent',
    assigneeActorId: 'actor-9',
    assigneeAgentId: 'agent-9',
    assignee: ACTOR_REF,
    dispatch: {
      kind: 'agent',
      actorId: 'actor-9',
      agentId: 'agent-9',
      state: 'running',
      runId: null,
    },
  }),
  record({
    id: 'a',
    title: 'Alpha',
    priority: 1,
    createdAt: '2026-01-02T00:00:00.000Z',
    statusKey: 'done',
    labels: ['label-a'],
    createdBy: { ...ACTOR_REF, kind: 'user', id: 'actor-u' },
  }),
  record({
    id: 'c',
    title: 'Charlie',
    priority: 1,
    createdAt: '2026-01-03T00:00:00.000Z',
    boardId: 'board-2',
    archivedAt: '2026-01-05T00:00:00.000Z',
  }),
  record({
    id: 'b',
    title: 'Bravo',
    priority: 3,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-09T00:00:00.000Z',
    type: 'bug',
  }),
];

interface ListRequest {
  boardId?: string;
  statusKey?: string;
  includeArchived?: boolean;
  assigneeActorId?: string;
  assigneeKind?: 'user' | 'agent' | 'none';
  assigneeAgentId?: string;
}

function matchesAssigneeKind(issue: IssueRecord, kind: 'user' | 'agent' | 'none'): boolean {
  if (kind === 'none') {
    return issue.assignee === null;
  }
  return issue.assignee?.kind === kind;
}

function remoteList(query: ListRequest): IssueRecord[] {
  return ROWS.filter((issue) => (query.includeArchived ? true : issue.archivedAt === null))
    .filter((issue) => (query.boardId ? issue.boardId === query.boardId : true))
    .filter((issue) => (query.statusKey ? issue.statusKey === query.statusKey : true))
    .filter((issue) =>
      query.assigneeActorId ? issue.assigneeActorId === query.assigneeActorId : true,
    )
    .filter((issue) =>
      query.assigneeKind === undefined ? true : matchesAssigneeKind(issue, query.assigneeKind),
    )
    .filter((issue) =>
      query.assigneeAgentId ? issue.assigneeAgentId === query.assigneeAgentId : true,
    );
}

const QUERIES: (IssueListFilter | undefined)[] = [
  undefined,
  {},
  { sort: 'createdAt', dir: 'desc' },
  { sort: 'priority' },
  { sort: 'priority', dir: 'desc' },
  { sort: 'title', dir: 'desc' },
  { sort: 'updatedAt' },
  { statusKey: 'todo' },
  { boardId: 'board-1' },
  { labelId: 'label-a' },
  { priority: 1 },
  { includeArchived: true },
  { assigneeKind: 'none' },
  { assigneeKind: 'agent' },
  { assigneeAgentId: 'agent-9', includeArchived: true },
  { sort: 'priority', includeArchived: true },
];

function orgAdapter() {
  return new OrgIssuePort({
    listIssues: {
      execute: async (request: { orgId: string } & ListRequest) => ({
        items: remoteList(request),
      }),
    },
    escalateIssue: { execute: async () => ({}) },
  } as never);
}

function relayAdapter(posted: WorkerOrgOperation[]) {
  return new RelayIssueTrackerPort({
    relayUrl: 'http://relay.invalid',
    orgId: 'org-1',
    token: 'token-1',
    runId: 'run-1',
    fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { operation: WorkerOrgOperation };
      posted.push(payload.operation);
      const operation = payload.operation;
      const items =
        operation.kind === 'issue.list'
          ? remoteList({
              ...(operation.boardId !== undefined ? { boardId: operation.boardId } : {}),
              ...(operation.assigneeActorId !== undefined
                ? { assigneeActorId: operation.assigneeActorId }
                : {}),
              ...(operation.assigneeKind !== undefined
                ? { assigneeKind: operation.assigneeKind }
                : {}),
              ...(operation.assigneeAgentId !== undefined
                ? { assigneeAgentId: operation.assigneeAgentId }
                : {}),
              includeArchived: operation.includeArchived === true,
            })
          : [];
      return new Response(JSON.stringify({ result: { items } }), { status: 200 });
    }) as typeof fetch,
  });
}

describe('issue list adapters parity', () => {
  test('org and relay adapters return identical order and total on a shared fixture set', async () => {
    const org = orgAdapter();
    const posted: WorkerOrgOperation[] = [];
    const relay = relayAdapter(posted);
    for (const query of QUERIES) {
      const orgResult = await org.list(SCOPE, query);
      const relayResult = await relay.list(SCOPE, query);
      const label = JSON.stringify(query ?? {});
      expect(
        relayResult.map((row) => row.id),
        `relay vs org for ${label}`,
      ).toEqual(orgResult.map((row) => row.id));
      expect(relayResult.length, `match size for ${label}`).toBe(orgResult.length);
    }
  });

  test('relay pushes existing filter fields to the host and sorts/windows locally', async () => {
    const posted: WorkerOrgOperation[] = [];
    const relay = relayAdapter(posted);
    const result = await relay.list(SCOPE, {
      boardId: 'board-1',
      includeArchived: true,
      sort: 'createdAt',
      dir: 'desc',
    });
    expect(posted[0]).toMatchObject({
      kind: 'issue.list',
      boardId: 'board-1',
      includeArchived: true,
    });
    expect(result.map((row) => row.id)).toEqual(['d', 'a', 'b']);
  });

  test('relay honors labelId/priority/type filters locally like the org helper', async () => {
    const relay = relayAdapter([]);
    expect((await relay.list(SCOPE, { labelId: 'label-a' })).map((row) => row.id)).toEqual(['a']);
    expect((await relay.list(SCOPE, { type: 'bug' })).map((row) => row.id)).toEqual(['b']);
    expect(
      (await relay.list(SCOPE, { priority: 1, includeArchived: true })).map((row) => row.id),
    ).toEqual(['a', 'c']);
  });
});

describe('relay issue tool payloads (W3-4)', () => {
  const KEPT_KEYS = ['displayName', 'handle', 'id', 'kind'];
  const RULE_TRACE = { ruleId: null, matchedRuleIds: [], skippedRules: [] };

  const avatarRow = record({
    id: 'r-seed',
    assigneeKind: 'agent',
    assigneeActorId: 'actor-9',
    assigneeAgentId: 'agent-9',
    assignee: ACTOR_REF,
    assignedBy: ACTOR_REF,
    createdBy: { ...ACTOR_REF, kind: 'user', handle: null },
    dispatch: {
      kind: 'agent',
      actorId: 'actor-9',
      agentId: 'agent-9',
      state: 'running',
      runId: null,
    },
  });

  function relayResponding(result: unknown, seen: string[] = []) {
    return new RelayIssueTrackerPort({
      relayUrl: 'http://relay.invalid',
      orgId: 'org-1',
      token: 'token-1',
      runId: 'run-1',
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        const payload = JSON.parse(String(init?.body)) as { operation: WorkerOrgOperation };
        seen.push(payload.operation.kind);
        return new Response(JSON.stringify({ result }), { status: 200 });
      }) as typeof fetch,
    });
  }

  function expectNoAvatars(payload: unknown) {
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('avatar');
    expect(serialized).not.toContain('base64');
  }

  test('issue.get detail (issue and subtasks) carries no avatar; refs keep canonical keys', async () => {
    const seen: string[] = [];
    const relay = relayResponding(
      {
        issue: avatarRow,
        comments: [],
        subtasks: [avatarRow],
        dependencies: [],
        dependents: [],
        attachments: [],
        rules: [],
      },
      seen,
    );
    const res = await relay.get(SCOPE, 'r-seed');
    expect(seen).toEqual(['issue.get']);
    expectNoAvatars(res);
    expect(Object.keys(res.issue.assignee ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(Object.keys(res.issue.assignedBy ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(Object.keys(res.issue.createdBy ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(res.subtasks[0]?.createdBy).toMatchObject({ id: 'actor-9', displayName: 'Worker' });
  });

  test('create/update/move/assign/archive/redispatch echoes carry no avatar', async () => {
    const seen: string[] = [];
    const echo = new RelayIssueTrackerPort({
      relayUrl: 'http://relay.invalid',
      orgId: 'org-1',
      token: 'token-1',
      runId: 'run-1',
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        const payload = JSON.parse(String(init?.body)) as { operation: WorkerOrgOperation };
        seen.push(payload.operation.kind);
        let result: unknown = avatarRow;
        if (
          payload.operation.kind === 'issue.create' ||
          payload.operation.kind === 'issue.assign'
        ) {
          result = { issue: avatarRow };
        }
        if (payload.operation.kind === 'issue.status') {
          result = { ...avatarRow, ruleTrace: RULE_TRACE };
        }
        return new Response(JSON.stringify({ result }), { status: 200 });
      }) as typeof fetch,
    });
    const created = await echo.create(SCOPE, { boardId: 'board-1', title: 'Card' });
    expectNoAvatars(created);
    expect(Object.keys(created.assignee ?? {}).sort()).toEqual(KEPT_KEYS);
    const moved = await echo.move(SCOPE, 'r-seed', { to: 'doing' });
    expectNoAvatars(moved);
    expect(moved.ruleTrace).toEqual(RULE_TRACE);
    expectNoAvatars(await echo.update(SCOPE, 'r-seed', { title: 'Renamed' }));
    expectNoAvatars(
      await echo.assign(SCOPE, 'r-seed', { target: { kind: 'actor', actorId: 'actor-9' } }),
    );
    expectNoAvatars(await echo.archive(SCOPE, 'r-seed', true));
    expectNoAvatars(await echo.redispatch(SCOPE, 'r-seed'));
    expect(seen).toEqual([
      'issue.create',
      'issue.status',
      'issue.update',
      'issue.assign',
      'issue.archive',
      'issue.redispatch',
    ]);
  });

  test('list rows from the hub come back without avatar', async () => {
    const relay = relayResponding({ items: [avatarRow, avatarRow] });
    const rows = await relay.list(SCOPE);
    expectNoAvatars(rows);
    expect(Object.keys(rows[0]?.assignee ?? {}).sort()).toEqual(KEPT_KEYS);
    expect(Object.keys(rows[0]?.createdBy ?? {}).sort()).toEqual(KEPT_KEYS);
  });
});
