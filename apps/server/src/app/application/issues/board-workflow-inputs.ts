import type { IssueRecord } from '../../domain/issue/issue.ts';

/** Snapshot of a card passed to workflow runs started from a card or board rule. */
export interface IssueWorkflowSnapshot {
  id: string;
  boardId: string;
  statusKey: string;
  title: string;
  description: string;
  priority: number;
  type: string;
  labels: string[];
  assignee: unknown;
  assigneeActorId: string | null;
  assigneeAgentId: string | null;
  parentIssueId: string | null;
  sourceId: string | null;
  workspaceSubpath: string | null;
  branch: string | null;
  worktreeOnStatus: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function issueWorkflowSnapshot(issue: IssueRecord): IssueWorkflowSnapshot {
  return {
    id: issue.id,
    boardId: issue.boardId,
    statusKey: issue.statusKey,
    title: issue.title,
    description: issue.description,
    priority: issue.priority,
    type: issue.type,
    labels: [...issue.labels],
    assignee: issue.assignee,
    assigneeActorId: issue.assigneeActorId,
    assigneeAgentId: issue.assigneeAgentId,
    parentIssueId: issue.parentIssueId,
    sourceId: issue.sourceId,
    workspaceSubpath: issue.workspaceSubpath,
    branch: issue.branch,
    worktreeOnStatus: issue.worktreeOnStatus,
    archivedAt: issue.archivedAt,
    createdAt: issue.createdAt,
    updatedAt: issue.updatedAt,
  };
}

/** Board rule workflow inputs always include the issue snapshot and action args. */
export function boardWorkflowInputs(
  issue: IssueRecord,
  args: Record<string, unknown> | undefined,
): Record<string, unknown> {
  return { issue: issueWorkflowSnapshot(issue), args: args === undefined ? {} : { ...args } };
}

/** Card-started workflow inputs include the issue snapshot plus user arguments. */
export function cardWorkflowInputs(
  issue: IssueRecord,
  inputs: Record<string, unknown> | undefined,
): Record<string, unknown> {
  return {
    ...(inputs === undefined ? {} : inputs),
    issue: issueWorkflowSnapshot(issue),
  };
}
