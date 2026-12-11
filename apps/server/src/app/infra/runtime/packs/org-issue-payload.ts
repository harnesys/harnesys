import type { CreateIssueBody, UpdateIssueBody, UpdateIssueStatusBody } from '@harnesys/contracts';
import type { IssueCreateInput, IssueMoveInput, IssueUpdateInput } from 'harnesys';

export function issueCreateBody(
  input: IssueCreateInput,
  sourceId: string | undefined = undefined,
): CreateIssueBody {
  return {
    boardId: input.boardId,
    title: input.title,
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.statusKey ? { statusKey: input.statusKey } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.type ? { type: input.type } : {}),
    ...(input.labels ? { labels: input.labels } : {}),
    ...(input.assigneeActorId !== undefined ? { assigneeActorId: input.assigneeActorId } : {}),
    ...(input.assigneeAgentId !== undefined ? { assigneeAgentId: input.assigneeAgentId } : {}),
    ...(input.parentIssueId ? { parentIssueId: input.parentIssueId } : {}),
    ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
    ...(input.dependencies ? { dependencies: input.dependencies } : {}),
    ...(sourceId !== undefined ? { sourceId } : {}),
    ...(input.workspaceSubpath !== undefined ? { workspaceSubpath: input.workspaceSubpath } : {}),
    ...(input.branch !== undefined ? { branch: input.branch } : {}),
    ...(input.worktreeOnStatus !== undefined ? { worktreeOnStatus: input.worktreeOnStatus } : {}),
    ...(input.clientKey !== undefined ? { clientKey: input.clientKey } : {}),
  };
}

export function issueUpdateBody(
  patch: IssueUpdateInput,
  sourceId: string | null | undefined = undefined,
): UpdateIssueBody {
  return {
    ...(patch.boardId ? { boardId: patch.boardId } : {}),
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.priority ? { priority: patch.priority } : {}),
    ...(patch.type ? { type: patch.type } : {}),
    ...(patch.labels ? { labels: patch.labels } : {}),
    ...(patch.assigneeActorId !== undefined ? { assigneeActorId: patch.assigneeActorId } : {}),
    ...(patch.assigneeAgentId !== undefined ? { assigneeAgentId: patch.assigneeAgentId } : {}),
    ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
    ...(sourceId !== undefined ? { sourceId } : {}),
    ...(patch.workspaceSubpath !== undefined ? { workspaceSubpath: patch.workspaceSubpath } : {}),
    ...(patch.branch !== undefined ? { branch: patch.branch } : {}),
    ...(patch.worktreeOnStatus !== undefined ? { worktreeOnStatus: patch.worktreeOnStatus } : {}),
  };
}

export function issueMoveBody(input: IssueMoveInput): UpdateIssueStatusBody {
  return {
    statusKey: input.to,
    ...(input.assigneeActorId !== undefined ? { assigneeActorId: input.assigneeActorId } : {}),
    ...(input.assigneeAgentId !== undefined ? { assigneeAgentId: input.assigneeAgentId } : {}),
  };
}
