import type { CapabilityScope, IssueRecord } from 'harnesys';

export const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

export const ACTOR_REF = {
  id: 'actor-9',
  kind: 'agent' as const,
  displayName: 'Worker',
  handle: 'worker',
  avatar: 'data:image/png;base64,QUJDREVGQUJDREVG',
  color: null,
  status: 'active' as const,
};

export function record(over: Partial<IssueRecord> & Pick<IssueRecord, 'id'>): IssueRecord {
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
