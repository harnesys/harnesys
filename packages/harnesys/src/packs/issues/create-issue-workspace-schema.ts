import type { IssueDependencyType, IssueType } from '../../ports/issue-tracker.ts';
import { DEPENDENCY_TYPES, ISSUE_TYPES } from './create-issue-tools.ts';

export interface IssueCreateInput {
  boardId: string;
  title: string;
  description?: string;
  statusKey?: string;
  priority?: number;
  type?: IssueType;
  labels?: string[];
  assigneeActorId?: string;
  assigneeAgentId?: string;
  parentIssueId?: string;
  startDate?: string;
  dueDate?: string;
  dependencies?: Array<{ dependsOnIssueId: string; type?: IssueDependencyType }>;
  sourcePath?: string;
  workspaceSubpath?: string;
  branch?: string;
  worktreeOnStatus?: string;
  clientKey?: string;
}

export interface IssueCreateToolInput extends Partial<IssueCreateInput> {
  issues?: IssueCreateInput[];
  compact?: boolean;
}

export interface IssueUpdateEntry {
  issueId: string;
  boardId?: string;
  title?: string;
  description?: string;
  priority?: number;
  type?: IssueType;
  labels?: string[];
  assigneeActorId?: string;
  assigneeAgentId?: string;
  parentIssueId?: string;
  startDate?: string;
  dueDate?: string;
  sourcePath?: string;
  workspaceSubpath?: string;
  branch?: string;
  worktreeOnStatus?: string;
}

export interface IssueUpdateToolInput extends Partial<IssueUpdateEntry> {
  updates?: IssueUpdateEntry[];
}

export const issueCreateProperties = {
  boardId: {
    type: 'string',
    description:
      'Board id from issue_board_list (must exist; board_create); in an issues batch also the default for entries without their own boardId',
  },
  title: { type: 'string' },
  description: { type: 'string' },
  statusKey: {
    type: 'string',
    description: 'Board status key (see issue_board_list statuses)',
  },
  priority: { type: 'integer', minimum: 1, maximum: 4 },
  type: { type: 'string', enum: ISSUE_TYPES },
  labels: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Label ids or exact existing titles (label action "list"); unknown labels fail — create them first with label action "create"',
  },
  assigneeActorId: {
    type: 'string',
    description: 'Canonical actor id from org_directory; people and agents share actors.',
  },
  assigneeAgentId: {
    type: 'string',
    description: 'Deprecated alias for an agent assignee; mapped to the agent actor.',
  },
  parentIssueId: {
    type: 'string',
    description: 'Parent issue id; any issue may be a parent (no depth limit).',
  },
  startDate: {
    type: 'string',
    description:
      'Planned start: ISO 8601 date-time with an offset or Z (e.g. 2026-03-03T14:30:00+03:00); seconds accepted, minutes typical. A YYYY-MM-DD value means all-day and starts at local midnight in the organization timezone. The roadmap draws the bar from startDate to dueDate. Omit for an unscheduled issue.',
  },
  dueDate: {
    type: 'string',
    description:
      'Deadline: ISO 8601 date-time with an offset or Z (e.g. 2026-03-03T17:00:00+03:00). A YYYY-MM-DD value means all-day and ends at local 23:59:59.999 in the organization timezone. Drives escalation at that exact instant.',
  },
  sourcePath: {
    type: 'string',
    description:
      'Absolute source root from source_list the issue runs in; omitted = the organization default source (isDefault entry). Every agent the issue is handed to runs in this same location, so set it for every card that belongs in a connected repository. A worktree path is rejected; pass branch for worktree semantics',
  },
  workspaceSubpath: {
    type: 'string',
    description:
      'Optional subfolder inside the issue source the run works in (relative, no ".."); created on the first run, shared by every agent',
  },
  branch: {
    type: 'string',
    description: 'Git branch for the run; the source must be a git source',
  },
  worktreeOnStatus: {
    type: 'string',
    description:
      'Board status key: entering it auto-creates a worktree for the branch (needs sourcePath + branch)',
  },
  clientKey: {
    type: 'string',
    maxLength: 128,
    description:
      'Retry-safe idempotency key, unique per board: a repeat create with the same clientKey returns the existing card with created:false and fires nothing — no rules, no dispatch, no comments, no events. Use for scheduled/retried creates',
  },
  dependencies: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        dependsOnIssueId: { type: 'string' },
        type: { type: 'string', enum: DEPENDENCY_TYPES },
      },
      required: ['dependsOnIssueId'],
    },
  },
};

export const issueUpdateProperties = {
  boardId: { type: 'string' },
  title: { type: 'string' },
  description: { type: 'string' },
  priority: { type: 'integer', minimum: 1, maximum: 4 },
  type: { type: 'string', enum: ISSUE_TYPES },
  labels: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Label ids or exact existing titles (label action "list"); unknown labels fail — create them first with label action "create"',
  },
  assigneeActorId: {
    type: 'string',
    description: 'Canonical actor id; use "unassign" to clear.',
  },
  assigneeAgentId: {
    type: 'string',
    description: 'Deprecated agent alias; use "unassign" to clear.',
  },
  parentIssueId: {
    type: 'string',
    description:
      'Re-parent under an existing issue id; "clear" detaches to the top level. Arbitrary depth is allowed; a self or descendant parent is rejected as a cycle.',
  },
  dueDate: {
    type: 'string',
    description:
      '"clear" unsets the due date; otherwise an ISO 8601 date-time with an offset or Z (e.g. 2026-03-03T14:30:00+03:00). A YYYY-MM-DD value means all-day and ends at local 23:59:59.999 in the organization timezone.',
  },
  startDate: {
    type: 'string',
    description:
      'Planned start: ISO 8601 date-time with an offset or Z (e.g. 2026-03-03T14:30:00+03:00); a YYYY-MM-DD value means all-day from local midnight in the organization timezone. "clear" unsets it.',
  },
  sourcePath: {
    type: 'string',
    description:
      'Absolute source root from source_list; "clear" = the organization default source. Every agent the issue is handed to runs in this location',
  },
  workspaceSubpath: {
    type: 'string',
    description:
      'Subfolder inside the issue source; "clear" removes it. Changing the source clears it unless passed explicitly',
  },
  branch: {
    type: 'string',
    description: 'Git branch for the run; "clear" unbinds',
  },
  worktreeOnStatus: {
    type: 'string',
    description:
      'Board status key: entering it auto-creates a worktree for the branch; "clear" disables',
  },
};
