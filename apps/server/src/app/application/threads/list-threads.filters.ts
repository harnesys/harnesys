import type { ThreadCategory } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import {
  isHiddenThreadKind,
  SUBAGENT_THREAD_KIND,
  type ThreadActiveRun,
  type ThreadKind,
  type ThreadRecord,
  WORKFLOW_THREAD_KIND,
} from '../../domain/thread/thread.ts';
import type { ThreadListFilter } from '../../domain/thread/thread-repository.port.ts';
import { originOf } from './thread-origin.ts';

const LIVE_RUN_STATUSES = new Set(['queued', 'running', 'waiting', 'needs_input']);

export interface ListThreadsFilterInput {
  includeArchived?: boolean;
  includeWorkflows?: boolean;
  categories?: readonly ThreadCategory[];
  issueId?: string;
  issueBoardId?: string;
  excludeIssueStatusKeys?: readonly string[];
  onlyActive?: boolean;
  excludeFinished?: boolean;
  limit?: number;
  offset?: number;
}

export function sqlThreadListFilterOf(input: ListThreadsFilterInput): ThreadListFilter {
  const filter: ThreadListFilter = {
    includeArchived: input.includeArchived === true,
    ...(input.issueId === undefined ? {} : { issueId: input.issueId }),
    ...(input.issueBoardId === undefined ? {} : { issueBoardId: input.issueBoardId }),
    ...(input.limit === undefined ? {} : { limit: input.limit }),
    ...(input.offset === undefined ? {} : { offset: input.offset }),
  };
  if (input.categories !== undefined) {
    const kinds = new Set<ThreadKind>();
    for (const category of input.categories) {
      switch (category) {
        case 'workflows':
          kinds.add(WORKFLOW_THREAD_KIND);
          break;
        case 'issues':
          kinds.add('issue');
          break;
        case 'people':
          kinds.add('direct');
          break;
        case 'groups':
          kinds.add('group');
          break;
        case 'agents':
        case 'runs':
        case 'evals':
          kinds.add('chat');
          break;
      }
    }
    filter.kinds = [...kinds];
  } else {
    filter.excludeKinds =
      input.includeWorkflows === true
        ? [SUBAGENT_THREAD_KIND]
        : [WORKFLOW_THREAD_KIND, SUBAGENT_THREAD_KIND];
  }
  return filter;
}

export interface ListThreadsFilterContext {
  activeByThread: ReadonlyMap<string, ThreadActiveRun>;
  issueById: ReadonlyMap<string, IssueRecord> | null;
  boardById: ReadonlyMap<string, IssueBoardRecord> | null;
  excludedStatusKeys: ReadonlySet<string> | null;
}

export function threadCategoryOf(thread: ThreadRecord): ThreadCategory {
  const origin = originOf(thread);
  if (thread.kind === 'workflow') {
    return 'workflows';
  }
  if (origin === 'eval') {
    return 'evals';
  }
  if (thread.kind === 'issue') {
    return 'issues';
  }
  if (thread.kind === 'direct') {
    return 'people';
  }
  if (thread.kind === 'group') {
    return 'groups';
  }
  if (origin === 'automation') {
    return 'runs';
  }
  return 'agents';
}

function isThreadActive(run: ThreadActiveRun | undefined): boolean {
  return run !== undefined && LIVE_RUN_STATUSES.has(run.status);
}

function matchesVisibility(
  thread: ThreadRecord,
  input: ListThreadsFilterInput,
  categories: ReadonlySet<ThreadCategory> | null,
): boolean {
  if (isHiddenThreadKind(thread.kind)) {
    const includeWorkflow =
      (input.includeWorkflows === true || categories?.has('workflows') === true) &&
      thread.kind === 'workflow';
    if (!includeWorkflow) {
      return false;
    }
  }
  if (input.includeArchived !== true && (thread.archivedAt ?? null) !== null) {
    return false;
  }
  const category = threadCategoryOf(thread);
  return categories === null || categories.has(category);
}

function matchesIssueFilter(
  thread: ThreadRecord,
  category: ThreadCategory,
  input: ListThreadsFilterInput,
  context: ListThreadsFilterContext,
): boolean {
  if (category !== 'issues') {
    return true;
  }
  const issue = thread.issueId ? context.issueById?.get(thread.issueId) : undefined;
  if (input.issueBoardId !== undefined && issue?.boardId !== input.issueBoardId) {
    return false;
  }
  if (
    context.excludedStatusKeys !== null &&
    issue !== undefined &&
    context.excludedStatusKeys.has(issue.statusKey)
  ) {
    return false;
  }
  if (input.excludeFinished === true && issue !== undefined) {
    const status = context.boardById
      ?.get(issue.boardId)
      ?.statuses.find((entry) => entry.key === issue.statusKey);
    if (status?.category === 'finished' || status?.category === 'cancelled') {
      return false;
    }
  }
  return true;
}

export function buildThreadListFilter(
  input: ListThreadsFilterInput,
  context: ListThreadsFilterContext,
): (thread: ThreadRecord) => boolean {
  const categories = input.categories === undefined ? null : new Set(input.categories);
  const hasIssueFilter =
    input.issueBoardId !== undefined ||
    input.excludeIssueStatusKeys !== undefined ||
    input.excludeFinished === true;
  return (thread) => {
    if (!matchesVisibility(thread, input, categories)) {
      return false;
    }
    if (input.onlyActive === true && !isThreadActive(context.activeByThread.get(thread.id))) {
      return false;
    }
    const category = threadCategoryOf(thread);
    return !hasIssueFilter || matchesIssueFilter(thread, category, input, context);
  };
}
