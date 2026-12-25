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
  boardId: { type: 'string', description: 'Board id (issue_board_list).' },
  title: { type: 'string', description: 'Non-empty title; required.' },
  description: { type: 'string' },
  statusKey: { type: 'string', description: 'Status key (issue_board_list).' },
  priority: { type: 'integer', minimum: 1, maximum: 4 },
  type: { type: 'string', enum: ISSUE_TYPES },
  labels: {
    type: 'array',
    items: { type: 'string' },
    description: 'Label ids or exact titles (label action list).',
  },
  assigneeActorId: { type: 'string', description: 'Actor id (org_directory).' },
  assigneeAgentId: { type: 'string', description: 'Deprecated agent alias.' },
  parentIssueId: { type: 'string' },
  startDate: { type: 'string', description: 'ISO 8601 or YYYY-MM-DD all-day.' },
  dueDate: { type: 'string', description: 'ISO 8601 or YYYY-MM-DD deadline.' },
  sourcePath: { type: 'string', description: 'Absolute source root (source_list).' },
  workspaceSubpath: { type: 'string', description: 'Relative subfolder in source.' },
  branch: { type: 'string', description: 'Git branch (git source).' },
  worktreeOnStatus: { type: 'string', description: 'Status key that creates a worktree.' },
  clientKey: {
    type: 'string',
    maxLength: 128,
    description: 'Unique per board; retry-safe.',
  },
  dependencies: {
    type: 'array',
    description: 'Blockers added at creation.',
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

function withoutDescriptions<T extends Record<string, Record<string, unknown>>>(properties: T) {
  return Object.fromEntries(
    Object.entries(properties).map(([key, value]) => {
      const { description: _description, ...rest } = value;
      return [key, rest];
    }),
  ) as { [K in keyof T]: Omit<T[K], 'description'> };
}

export const issueCreateEntryProperties = withoutDescriptions(issueCreateProperties);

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
