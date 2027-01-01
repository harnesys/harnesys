import type { AssignmentTarget } from '@harnesys/contracts';
import type { IssueDependencyType } from './issue-board.ts';

export type AssigneeKind = 'user' | 'agent' | 'none';

export type IssueType =
  | 'initiative'
  | 'epic'
  | 'story'
  | 'task'
  | 'bug'
  | 'research'
  | 'feature'
  | 'improvement'
  | 'review';

export interface IssueCreateInput {
  boardId: string;
  title: string;
  description?: string;
  statusKey?: string;
  priority?: number;
  type?: IssueType;
  labels?: string[];
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
  parentIssueId?: string;
  startDate?: string | null;
  dueDate?: string | null;
  dependencies?: Array<{ dependsOnIssueId: string; type?: IssueDependencyType }>;
  sourcePath?: string;
  workspaceSubpath?: string;
  branch?: string;
  worktreeOnStatus?: string;
  clientKey?: string;
}

export interface IssueUpdateInput {
  boardId?: string;
  title?: string;
  description?: string;
  priority?: number;
  type?: IssueType;
  labels?: string[];
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
  parentIssueId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  sourcePath?: string | null;
  workspaceSubpath?: string | null;
  branch?: string | null;
  worktreeOnStatus?: string | null;
}

export interface IssueMoveInput {
  to: string;
  assigneeActorId?: string | null;
  assigneeAgentId?: string | null;
  comment?: string;
}

export interface IssueAssignInput {
  target: AssignmentTarget;
  note?: string;
  stopActiveRun?: boolean;
}

export type IssueListSort = 'createdAt' | 'updatedAt' | 'priority' | 'title';
export type IssueListDir = 'asc' | 'desc';

export interface IssueListFilter {
  boardId?: string;
  statusKey?: string;
  assigneeActorId?: string;
  assigneeKind?: AssigneeKind;
  assigneeAgentId?: string;
  labelId?: string;
  priority?: number;
  type?: IssueType;
  query?: string;
  includeArchived?: boolean;
  sort?: IssueListSort;
  dir?: IssueListDir;
}

export interface IssueSourceAttachmentInput {
  sourceRoot?: string;
  filePath: string;
  name?: string;
}

export interface IssueGetOptions {
  statusKey?: string;
}
