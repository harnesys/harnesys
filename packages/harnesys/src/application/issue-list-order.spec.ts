import { describe, expect, test } from 'bun:test';
import type { IssueRecord } from '../ports/issue-tracker.ts';
import {
  DEFAULT_ISSUE_LIST_DIR,
  DEFAULT_ISSUE_LIST_SORT,
  sortIssueRecords,
} from './issue-list-order.ts';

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
    worktree: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

const FIXTURES: IssueRecord[] = [
  record({ id: 'c', title: 'Beta', priority: 1, createdAt: '2026-01-03T00:00:00.000Z' }),
  record({ id: 'a', title: 'alpha', priority: 1, createdAt: '2026-01-01T00:00:00.000Z' }),
  record({
    id: 'b',
    title: 'Gamma',
    priority: 3,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-09T00:00:00.000Z',
  }),
  record({ id: 'd', title: 'Delta', priority: 1, createdAt: '2026-01-02T00:00:00.000Z' }),
];

const ids = (rows: IssueRecord[]) => rows.map((row) => row.id);

describe('sortIssueRecords', () => {
  test('defaults to createdAt asc (deterministic, not storage order)', () => {
    expect(DEFAULT_ISSUE_LIST_SORT).toBe('createdAt');
    expect(DEFAULT_ISSUE_LIST_DIR).toBe('asc');
    expect(ids(sortIssueRecords(FIXTURES))).toEqual(['a', 'b', 'd', 'c']);
  });

  test('createdAt desc reverses the primary key, id tie-break stays asc', () => {
    const tied = [
      record({ id: 'z', createdAt: '2026-01-01T00:00:00.000Z' }),
      record({ id: 'y', createdAt: '2026-01-01T00:00:00.000Z' }),
    ];
    expect(ids(sortIssueRecords(tied, 'createdAt', 'desc'))).toEqual(['y', 'z']);
    expect(ids(sortIssueRecords(FIXTURES, 'createdAt', 'desc'))).toEqual(['c', 'b', 'd', 'a']);
  });

  test('priority ties break by createdAt then id', () => {
    expect(ids(sortIssueRecords(FIXTURES, 'priority'))).toEqual(['a', 'd', 'c', 'b']);
    expect(ids(sortIssueRecords(FIXTURES, 'priority', 'desc'))).toEqual(['b', 'a', 'd', 'c']);
  });

  test('updatedAt orders by the touch time with ties by createdAt then id; title is lexicographic', () => {
    expect(ids(sortIssueRecords(FIXTURES, 'updatedAt'))).toEqual(['a', 'd', 'c', 'b']);
    expect(ids(sortIssueRecords(FIXTURES, 'title'))).toEqual(['c', 'd', 'b', 'a']);
  });
});
