import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import type { Thread } from '@/entities/thread';
import { issueThreadsView } from './issue-threads-view';

function thread(id: string, overrides: Partial<Thread> = {}): Thread {
  return {
    id,
    title: id,
    kind: 'issue',
    issueId: 'issue-1',
    agentId: null,
    members: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    unread: false,
    workspaceRef: null,
    ...overrides,
  };
}

function issue(id: string, boardId: string, archivedAt: string | null = null): IssueRecord {
  return {
    id,
    boardId,
    title: id,
    statusKey: 'todo',
    archivedAt,
  } as IssueRecord;
}

function board(id: string): IssueBoardRecord {
  return {
    id,
    name: id,
    description: '',
    color: '#000000',
    icon: 'square-kanban',
    departmentId: null,
    status: 'active',
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    statuses: [],
    rules: [],
  };
}

const baseState = {
  boardScope: 'all',
  hiddenStatuses: [],
  onlyActive: false,
};

describe('issueThreadsView archive view', () => {
  test('list mode shows only active threads and hides archived issues', () => {
    const threads = [
      thread('active'),
      thread('archived-thread', { archivedAt: '2026-01-02T00:00:00.000Z' }),
      thread('archived-issue-thread', { issueId: 'issue-2' }),
    ];
    const view = issueThreadsView({
      threads,
      issues: [
        issue('issue-1', 'board-1'),
        issue('issue-2', 'board-1', '2026-01-02T00:00:00.000Z'),
      ],
      boards: [board('board-1')],
      state: { ...baseState, archivedView: false },
      activeBoardId: null,
      activeThreadId: null,
      showFinished: true,
      isActive: () => false,
    });
    expect(view.visible.map((item) => item.id)).toEqual(['active']);
    expect(view.archivedVisible).toEqual([]);
  });

  test('archived mode shows only archived threads and threads of archived issues', () => {
    const threads = [
      thread('active'),
      thread('archived-thread', { archivedAt: '2026-01-02T00:00:00.000Z' }),
      thread('archived-issue-thread', { issueId: 'issue-2' }),
    ];
    const view = issueThreadsView({
      threads,
      issues: [
        issue('issue-1', 'board-1'),
        issue('issue-2', 'board-1', '2026-01-02T00:00:00.000Z'),
      ],
      boards: [board('board-1')],
      state: { ...baseState, archivedView: true },
      activeBoardId: null,
      activeThreadId: null,
      showFinished: true,
      isActive: () => false,
    });
    expect(view.visible).toEqual([]);
    expect(view.archivedVisible.map((item) => item.id).sort()).toEqual([
      'archived-issue-thread',
      'archived-thread',
    ]);
  });
});
