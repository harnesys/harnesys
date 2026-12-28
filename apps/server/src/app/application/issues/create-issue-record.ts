import type { CreateIssueBody } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueInsert } from '../../domain/issue/issue.ts';
import { boardStatusIsClosed } from './issue-rule-support.ts';
import { validateWorkspaceSubpath } from './issue-subpath.ts';

export function buildIssueInsertRecord(input: {
  orgId: string;
  body: CreateIssueBody;
  board: IssueBoardRecord;
  statusKey: string;
  labels: string[];
  startDate: string | null;
  dueDate: string | null;
  byActorId: string | null;
}): IssueInsert {
  const { orgId, body, board, statusKey, labels, startDate, dueDate, byActorId } = input;
  const now = new Date().toISOString();
  const closed = boardStatusIsClosed(board, statusKey);
  return {
    id: crypto.randomUUID(),
    orgId,
    boardId: body.boardId,
    title: body.title,
    description: body.description ?? '',
    statusKey,
    priority: body.priority ?? 3,
    type: body.type ?? 'task',
    createdByActorId: byActorId,
    labels,
    parentIssueId: body.parentIssueId ?? null,
    startDate,
    dueDate,
    closedAt: closed ? now : null,
    fireTrail: [],
    sourceId: body.sourceId ?? null,
    workspaceSubpath:
      body.workspaceSubpath === undefined ? null : validateWorkspaceSubpath(body.workspaceSubpath),
    branch: body.branch ?? null,
    worktreeOnStatus: body.worktreeOnStatus ?? null,
    clientKey: body.clientKey ?? null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}
