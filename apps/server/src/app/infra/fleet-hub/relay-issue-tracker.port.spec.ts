import { describe, expect, test } from 'bun:test';
import type { WorkerOrgOperation } from '@harnesys/contracts';
import { type IssueListFilter, type IssueRecord, issueMatchesSearch } from 'harnesys';
import { OrgIssuePort } from '../runtime/packs/org-issue.port.ts';
import { ACTOR_REF, record, SCOPE } from './relay-issue-tracker.fixtures.ts';
import { RelayIssueTrackerPort } from './relay-issue-tracker.port.ts';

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
    description: 'Compile invoice token',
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
  query?: string;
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
    )
    .filter((issue) => issueMatchesSearch(issue, query.query));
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
  { query: 'invoice' },
  { query: 'brav' },
  { query: 'invoice alpha' },
];

function orgAdapter() {
  return new OrgIssuePort({
    listIssues: {
      execute: async (request: { orgId: string } & ListRequest) => ({
        items: remoteList(request),
      }),
    },
    listSources: { execute: async () => ({ sources: [] }) },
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
              ...(operation.query !== undefined ? { query: operation.query } : {}),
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
