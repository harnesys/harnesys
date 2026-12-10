import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  IssueDependencyType,
  IssueTrackerPort,
  IssueTransitionResult,
  IssueType,
  IssueUpdateInput,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import { DEPENDENCY_TYPES, ISSUE_TYPES } from './create-issue-tools.ts';
import { runGuard } from './run-guard.ts';
import { sourceLocationWarning } from './source-location-warning.ts';
export interface CreateIssueWorkspaceToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}
interface IssueCreateInput {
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
  dueDate?: string;
  dependencies?: Array<{ dependsOnIssueId: string; type?: IssueDependencyType }>;
  sourceId?: string;
  workspaceSubpath?: string;
  branch?: string;
  worktreeOnStatus?: string;
  clientKey?: string;
}
interface IssueCreateToolInput extends Partial<IssueCreateInput> {
  issues?: IssueCreateInput[];
  compact?: boolean;
}
interface IssueUpdateEntry {
  issueId: string;
  boardId?: string;
  title?: string;
  description?: string;
  priority?: number;
  type?: IssueType;
  labels?: string[];
  assigneeActorId?: string;
  assigneeAgentId?: string;
  dueDate?: string;
  sourceId?: string;
  workspaceSubpath?: string;
  branch?: string;
  worktreeOnStatus?: string;
}
interface IssueUpdateToolInput extends Partial<IssueUpdateEntry> {
  updates?: IssueUpdateEntry[];
}
function clearable(value: string | undefined): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  return value === 'clear' ? null : value;
}
function compactIssue(issue: IssueTransitionResult, warning?: string) {
  return {
    id: issue.id,
    title: issue.title,
    statusKey: issue.statusKey,
    ...(issue.created === false ? { created: false } : {}),
    ...(issue.fireSuppressed === undefined ? {} : { fireSuppressed: issue.fireSuppressed }),
    ...(warning === undefined ? {} : { warning }),
  };
}
function issueUpdatePatch(input: IssueUpdateToolInput): IssueUpdateInput {
  return {
    boardId: input.boardId,
    title: input.title,
    description: input.description,
    priority: input.priority,
    type: input.type,
    labels: input.labels,
    assigneeActorId:
      input.assigneeActorId === 'unassign' ? null : (input.assigneeActorId ?? undefined),
    assigneeAgentId:
      input.assigneeAgentId === 'unassign' ? null : (input.assigneeAgentId ?? undefined),
    dueDate: clearable(input.dueDate),
    sourceId: clearable(input.sourceId),
    workspaceSubpath: clearable(input.workspaceSubpath),
    branch: clearable(input.branch),
    worktreeOnStatus: clearable(input.worktreeOnStatus),
  };
}
const issueCreateProperties = {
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
      'Label ids or exact existing titles (label_list); unknown labels fail — label_create first',
  },
  assigneeActorId: {
    type: 'string',
    description: 'Canonical actor id from org_directory; people and agents share actors.',
  },
  assigneeAgentId: {
    type: 'string',
    description: 'Deprecated alias for an agent assignee; mapped to the agent actor.',
  },
  parentIssueId: { type: 'string' },
  dueDate: { type: 'string' },
  sourceId: {
    type: 'string',
    description:
      'Source id from source_list the issue runs in; omitted = the organization Workspace (isWorkspace entry). Every agent the issue is handed to runs in this same location, so set it for every card that belongs in a connected repository',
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
      'Board status key: entering it auto-creates a worktree for the branch (needs sourceId + branch)',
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
const issueUpdateProperties = {
  boardId: { type: 'string' },
  title: { type: 'string' },
  description: { type: 'string' },
  priority: { type: 'integer', minimum: 1, maximum: 4 },
  type: { type: 'string', enum: ISSUE_TYPES },
  labels: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Label ids or exact existing titles (label_list); unknown labels fail — label_create first',
  },
  assigneeActorId: {
    type: 'string',
    description: 'Canonical actor id; use "unassign" to clear.',
  },
  assigneeAgentId: {
    type: 'string',
    description: 'Deprecated agent alias; use "unassign" to clear.',
  },
  dueDate: { type: 'string', description: '"clear" unsets the due date' },
  sourceId: {
    type: 'string',
    description:
      'Source id from source_list; "clear" = the organization Workspace. Every agent the issue is handed to runs in this location',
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
export function createIssueWorkspaceTools(deps: CreateIssueWorkspaceToolsParams): ToolDefinition[] {
  const createEntry = (scope: CapabilityScope, entry: IssueCreateInput) =>
    deps.issues.create(scope, {
      boardId: entry.boardId,
      title: entry.title,
      description: entry.description,
      statusKey: entry.statusKey,
      priority: entry.priority,
      type: entry.type,
      labels: entry.labels,
      ...(entry.assigneeActorId !== undefined ? { assigneeActorId: entry.assigneeActorId } : {}),
      ...(entry.assigneeAgentId !== undefined ? { assigneeAgentId: entry.assigneeAgentId } : {}),
      parentIssueId: entry.parentIssueId,
      dueDate: entry.dueDate ?? null,
      dependencies: entry.dependencies,
      sourceId: entry.sourceId,
      workspaceSubpath: entry.workspaceSubpath,
      branch: entry.branch,
      worktreeOnStatus: entry.worktreeOnStatus,
      clientKey: entry.clientKey,
    });
  const createOne = async (scope: CapabilityScope, entry: IssueCreateInput, compact: boolean) => {
    const sources = entry.sourceId === undefined ? await deps.issues.listSources(scope) : undefined;
    const created = await createEntry(scope, entry);
    const warning =
      sources === undefined || created.sourceId !== null
        ? undefined
        : sourceLocationWarning(sources, [created.id]);
    if (compact) {
      return compactIssue(created, warning);
    }
    return warning === undefined ? created : { ...created, warning };
  };
  const createBatch = async (scope: CapabilityScope, input: IssueCreateToolInput) => {
    if (input.title !== undefined) {
      throw new Error('Provide either title or issues, not both');
    }
    const sources = input.issues?.some((entry) => entry.sourceId === undefined)
      ? await deps.issues.listSources(scope)
      : undefined;
    const outcome = await runBatch(
      input.issues ?? [],
      'issues',
      (entry) => {
        const boardId = entry.boardId ?? input.boardId;
        if (boardId === undefined) {
          throw new Error('entry needs boardId, or pass a top-level boardId as the batch default');
        }
        return createEntry(scope, { ...entry, boardId });
      },
      (entry, error) => ({ title: entry.title, error }),
    );
    const duplicates = outcome.items.filter((item) => item.created === false).length;
    const unsourced = [
      ...new Set(outcome.items.filter((item) => item.sourceId === null).map((item) => item.id)),
    ];
    const warning = sources === undefined ? undefined : sourceLocationWarning(sources, unsourced);
    return {
      created: outcome.done - duplicates,
      duplicates,
      ...(warning === undefined ? {} : { warning }),
      issues:
        input.compact === true ? outcome.items.map((item) => compactIssue(item)) : outcome.items,
      failed: outcome.failed,
    };
  };
  return [
    tool('issue_create', {
      group: 'issues',
      description: `Create an issue on a board (boardId from issue_board_list); assign with assigneeActorId. Creating in a work column with an agent assignee fires that agent; a person never starts a run; open blockers suppress the firing (the issue is still created and assigned; fireSuppressed names the blockers). dependencies adds blockers at creation. clientKey makes a create retry-safe, unique per board: a repeat with the same clientKey returns the existing card with created:false and fires nothing — no rules, no dispatch, no comments, no events; a fresh create answers created:true. The location belongs to the issue, not the agent: every run on it, by any agent it is handed to, uses the same source. With a branch, its worktree is used if it exists, else a checkout on that branch, else the worktree is created automatically and the run waits until it is ready (Create now still pre-creates it). One issue or an issues batch ({ created, duplicates, issues, failed, warning? }): duplicates counts entries whose clientKey already existed (each returns the existing card, never fires anything); two identical clientKeys in one batch create once and the second is a duplicate; compact returns short summaries. A card without a sourceId returns a warning when connected repositories exist: its runs start in the organization Workspace, so set sourceId (issue_update) when the work belongs in a repository.`,
      input: {
        type: 'object',
        properties: {
          ...issueCreateProperties,
          compact: {
            type: 'boolean',
            description:
              'Compact summaries { id, title, statusKey, created:false?, fireSuppressed?, warning? } instead of full issues (single and batch items); top level',
          },
          issues: {
            type: 'array',
            items: {
              type: 'object',
              properties: issueCreateProperties,
              required: ['title'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueCreateToolInput;
          if (input.issues !== undefined) {
            return await createBatch(scope, input);
          }
          if (input.boardId === undefined || input.title === undefined) {
            throw new Error('Provide boardId and title, or an issues array');
          }
          return await createOne(
            scope,
            { ...input, boardId: input.boardId, title: input.title },
            input.compact === true,
          );
        }),
    }),
    tool('issue_update', {
      group: 'issues',
      description: `Edit an issue without changing its column: title, description, priority, type, labels, assignee, dueDate, boardId, location (sourceId/branch), worktreeOnStatus. The location belongs to the issue: every agent it is handed to runs in the same place. Reassigning in a work column fires the new agent. One issueId or an updates batch; a batch reports { updated, failed }.`,
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          ...issueUpdateProperties,
          updates: {
            type: 'array',
            items: {
              type: 'object',
              properties: { issueId: { type: 'string' }, ...issueUpdateProperties },
              required: ['issueId'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueUpdateToolInput;
          if (input.updates !== undefined) {
            if (input.issueId !== undefined) {
              throw new Error('Provide either issueId or updates, not both');
            }
            const outcome = await runBatch(
              input.updates,
              'updates',
              (entry) => deps.issues.update(scope, entry.issueId, issueUpdatePatch(entry)),
              (entry, error) => ({ issueId: entry.issueId, error }),
            );
            return { updated: outcome.done, failed: outcome.failed };
          }
          if (input.issueId === undefined) {
            throw new Error('Provide issueId or an updates array');
          }
          return await deps.issues.update(scope, input.issueId, issueUpdatePatch(input));
        }),
    }),
  ];
}
