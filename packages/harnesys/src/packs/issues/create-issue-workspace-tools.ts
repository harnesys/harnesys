import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  IssueTrackerPort,
  IssueTransitionResult,
  IssueUpdateInput,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { runBatch } from './batch.ts';
import {
  type IssueCreateInput,
  type IssueCreateToolInput,
  type IssueUpdateEntry,
  type IssueUpdateToolInput,
  issueCreateEntryProperties,
  issueCreateProperties,
  issueUpdateProperties,
} from './create-issue-workspace-schema.ts';
import { runGuard } from './run-guard.ts';
import { sourceLocationWarning } from './source-location-warning.ts';
export interface CreateIssueWorkspaceToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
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
function definedEntries<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}
function batchDefaultsOf(input: IssueCreateToolInput): Partial<IssueCreateInput> {
  const { issues, compact, title, ...rest } = input;
  return definedEntries(rest);
}
function validateCreateEntry(entry: IssueCreateInput, label: string): void {
  if (typeof entry.title !== 'string' || entry.title.trim() === '') {
    throw new Error(`${label}: title must be a non-empty string (issue_create title is required)`);
  }
  if (entry.assigneeActorId !== undefined && entry.assigneeAgentId !== undefined) {
    throw new Error(`${label}: provide either assigneeActorId or assigneeAgentId, not both`);
  }
  if (
    entry.worktreeOnStatus !== undefined &&
    (entry.sourcePath === undefined || entry.branch === undefined)
  ) {
    throw new Error(
      `${label}: worktreeOnStatus requires sourcePath and branch; pass both on the issue or as batch defaults`,
    );
  }
}
function issueUpdatePatch(input: IssueUpdateEntry | IssueUpdateToolInput): IssueUpdateInput {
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
    startDate: clearable(input.startDate),
    sourcePath: clearable(input.sourcePath),
    workspaceSubpath: clearable(input.workspaceSubpath),
    branch: clearable(input.branch),
    worktreeOnStatus: clearable(input.worktreeOnStatus),
    parentIssueId: clearable(input.parentIssueId),
  };
}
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
      startDate: entry.startDate ?? null,
      dueDate: entry.dueDate ?? null,
      dependencies: entry.dependencies,
      sourcePath: entry.sourcePath,
      workspaceSubpath: entry.workspaceSubpath,
      branch: entry.branch,
      worktreeOnStatus: entry.worktreeOnStatus,
      clientKey: entry.clientKey,
    });
  const createOne = async (scope: CapabilityScope, entry: IssueCreateInput, compact: boolean) => {
    validateCreateEntry(entry, 'issue_create');
    const sources =
      entry.sourcePath === undefined ? await deps.issues.listSources(scope) : undefined;
    const created = await createEntry(scope, entry);
    const warning =
      sources === undefined || created.sourceName !== null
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
    const sources = input.issues?.some((entry) => entry.sourcePath === undefined)
      ? await deps.issues.listSources(scope)
      : undefined;
    const defaults = batchDefaultsOf(input);
    let index = 0;
    const outcome = await runBatch(
      input.issues ?? [],
      'issues',
      (entry) => {
        const position = index;
        index += 1;
        const merged = { ...defaults, ...definedEntries(entry) } as IssueCreateInput;
        const boardId = merged.boardId;
        if (boardId === undefined) {
          throw new Error('entry needs boardId, or pass a top-level boardId as the batch default');
        }
        validateCreateEntry({ ...merged, boardId }, `issues[${position}]`);
        return createEntry(scope, { ...merged, boardId });
      },
      (entry, error) => ({ title: entry.title, error }),
    );
    const duplicates = outcome.items.filter((item) => item.created === false).length;
    const unsourced = [
      ...new Set(outcome.items.filter((item) => item.sourcePath === null).map((item) => item.id)),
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
      sideEffect: 'write',
      group: 'issues',
      description: `Create an issue on a board (boardId from issue_board_list), or an issues batch. Assign with assigneeActorId; creating in a started column with an agent fires it (a person never starts a run; open blockers suppress firing and the result carries fireSuppressed). dependencies adds blockers at creation. sourcePath is an absolute source root from source_list (worktree paths rejected; omitted = org default source, warning names connected repos). clientKey is a per-board retry-safe key: a repeat returns the existing card with created:false and fires nothing. Single returns the issue; batch returns { created, duplicates, issues, failed, warning? } and applies top-level fields as entry defaults. compact=true returns { id, title, statusKey, created:false?, fireSuppressed?, warning? } summaries. Fields, dependencies, worktrees and validation: issue-ops references/issue-create.md.`,
      input: {
        type: 'object',
        properties: {
          ...issueCreateProperties,
          compact: {
            type: 'boolean',
            description: 'Compact summaries instead of full issues.',
          },
          issues: {
            type: 'array',
            description:
              'Batch entries (same fields; title required; top-level fields are defaults).',
            items: {
              type: 'object',
              properties: issueCreateEntryProperties,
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
      sideEffect: 'write',
      group: 'issues',
      description: `Edit an issue without changing its column: title, description, priority, type, labels, assignee, startDate, dueDate, parentIssueId, boardId, location (sourcePath/branch), worktreeOnStatus. parentIssueId re-parents under an existing issue, "clear" detaches to the top level; arbitrary depth is allowed and a self or descendant parent is rejected as a cycle. startDate is the planned start (ISO 8601 date-time with an offset or Z, e.g. 2026-03-03T14:30:00+03:00; a YYYY-MM-DD value means all-day from local midnight in the organization timezone) the roadmap draws the bar from; dueDate stays the deadline and drives escalation at that exact instant (a YYYY-MM-DD value ends at local 23:59:59.999 in the organization timezone). The location belongs to the issue: every agent it is handed to runs in the same place. A location edit (sourcePath/branch/workspaceSubpath) is allowed for the card's own active run; another agent's active run returns the active-execution conflict. sourcePath is the absolute source root from source_list; a worktree path is rejected. Reassigning in a work column fires the new agent unless a running or unhandled script gate blocks dispatch with blockedReason; as an explicit assignment it may bypass a settled failed script gate but never a running or unhandled script. One issueId or an updates batch; a batch reports { updated, failed }.`,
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
