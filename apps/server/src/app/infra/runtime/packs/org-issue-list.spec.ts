import { describe, expect, test } from 'bun:test';
import type { IssueRecord } from 'harnesys';
import { filterIssueList } from './org-issue-list.ts';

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
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    sourceName: null,
    sourcePath: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    worktree: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

const ACTOR_REF = {
  id: 'actor-1',
  kind: 'agent' as const,
  displayName: 'Worker',
  handle: 'worker',
  avatar: 'data:image/png;base64,AAAAAAAAAAAA',
  color: null,
  status: 'active' as const,
};

const ROWS: IssueRecord[] = [
  record({
    id: 'r1',
    title: 'Release',
    priority: 1,
    createdAt: '2026-01-04T00:00:00.000Z',
    labels: ['label-a'],
    statusKey: 'done',
    createdBy: ACTOR_REF,
    assignedBy: ACTOR_REF,
  }),
  record({
    id: 'r2',
    title: 'Alpha',
    priority: 3,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-09T00:00:00.000Z',
  }),
  record({
    id: 'r3',
    title: 'Beta',
    description: 'Compile authentication token',
    priority: 1,
    createdAt: '2026-01-02T00:00:00.000Z',
    archivedAt: '2026-01-05T00:00:00.000Z',
    type: 'bug',
  }),
];

const ids = (rows: IssueRecord[]) => rows.map((row) => row.id);

describe('filterIssueList (org adapter)', () => {
  test('default order is createdAt asc with id tie-break, not storage order', () => {
    expect(ids(filterIssueList(ROWS, { includeArchived: true }))).toEqual(['r2', 'r3', 'r1']);
  });

  test('sort table: createdAt desc, priority with ties by createdAt then id, title, updatedAt', () => {
    expect(
      ids(filterIssueList(ROWS, { includeArchived: true, sort: 'createdAt', dir: 'desc' })),
    ).toEqual(['r1', 'r2', 'r3']);
    expect(ids(filterIssueList(ROWS, { includeArchived: true, sort: 'priority' }))).toEqual([
      'r3',
      'r1',
      'r2',
    ]);
    expect(ids(filterIssueList(ROWS, { includeArchived: true, sort: 'title' }))).toEqual([
      'r2',
      'r3',
      'r1',
    ]);
    expect(ids(filterIssueList(ROWS, { includeArchived: true, sort: 'updatedAt' }))).toEqual([
      'r3',
      'r1',
      'r2',
    ]);
  });

  test('every match comes back sorted; paging is the tool envelope job, not the port', () => {
    expect(ids(filterIssueList(ROWS, { includeArchived: true }))).toEqual(['r2', 'r3', 'r1']);
    expect(filterIssueList(ROWS, { includeArchived: true })).toHaveLength(3);
  });

  test('predicates: labelId, priority, type and includeArchived keep their old narrowing', () => {
    expect(ids(filterIssueList(ROWS, { labelId: 'label-a' }))).toEqual(['r1']);
    expect(ids(filterIssueList(ROWS, { priority: 1 }))).toEqual(['r1']);
    expect(ids(filterIssueList(ROWS, { type: 'bug', includeArchived: true }))).toEqual(['r3']);
    expect(filterIssueList(ROWS)).toHaveLength(2);
  });

  test('query matches title and description word prefixes across all terms', () => {
    expect(ids(filterIssueList(ROWS, { query: 'auth', includeArchived: true }))).toEqual(['r3']);
    expect(ids(filterIssueList(ROWS, { query: 'compil token', includeArchived: true }))).toEqual([
      'r3',
    ]);
    expect(ids(filterIssueList(ROWS, { query: 'release' }))).toEqual(['r1']);
    expect(filterIssueList(ROWS, { query: 'release beta' })).toEqual([]);
  });
});
