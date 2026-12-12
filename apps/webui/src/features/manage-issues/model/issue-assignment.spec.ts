import { describe, expect, test } from 'bun:test';
import type { IssueDispatchState } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { dispatchLine, issueWaitingForFreeRun } from './issue-assignment.ts';

const NOW = '2026-01-01T00:00:00.000Z';

function issue(dispatch: IssueDispatchState, retryAt: string | null = null): IssueRecord {
  return {
    id: 'issue-1',
    boardId: 'board-1',
    title: 'Fix',
    description: '',
    statusKey: 'doing',
    priority: 2,
    type: 'task',
    assignee: {
      id: 'actor-agent-1',
      kind: 'agent',
      displayName: 'Coder',
      handle: null,
      avatar: null,
      color: null,
      status: 'active',
    },
    assigneeActorId: 'actor-agent-1',
    assigneeKind: 'agent',
    assignedBy: null,
    assignedAt: null,
    createdBy: null,
    dispatch,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('issueWaitingForFreeRun', () => {
  test('an agent waiting for a free run has no active run', () => {
    const record = issue(
      {
        kind: 'agent',
        actorId: 'actor-agent-1',
        agentId: 'agent-1',
        state: 'waiting',
        runId: null,
      },
      NOW,
    );
    expect(issueWaitingForFreeRun(record)).toBe(true);
    expect(dispatchLine(record)).toEqual({
      text: 'Waiting for a free run: Coder',
      tone: 'agent',
      retryAt: NOW,
    });
  });

  test('an active run parked in waiting is not waiting for a free run', () => {
    const retryAt = new Date(Date.now() + 60_000).toISOString();
    const record = issue(
      {
        kind: 'agent',
        actorId: 'actor-agent-1',
        agentId: 'agent-1',
        state: 'waiting',
        runId: 'run-1',
      },
      retryAt,
    );
    record.fireTrail = [
      {
        agentId: 'agent-1',
        statusKey: 'doing',
        reason: 'override',
        outcome: 'thread-busy',
        at: NOW,
      },
    ];
    expect(issueWaitingForFreeRun(record)).toBe(false);
    expect(dispatchLine(record)).toEqual({ text: 'Waiting on Coder', tone: 'agent' });
  });

  test('a future thread-busy retry still counts as waiting for a free run', () => {
    const retryAt = new Date(Date.now() + 60_000).toISOString();
    const record = issue(
      { kind: 'agent', actorId: 'actor-agent-1', agentId: 'agent-1', state: 'idle', runId: null },
      retryAt,
    );
    record.fireTrail = [
      {
        agentId: 'agent-1',
        statusKey: 'doing',
        reason: 'override',
        outcome: 'thread-busy',
        at: NOW,
      },
    ];
    expect(issueWaitingForFreeRun(record)).toBe(true);
  });
});
