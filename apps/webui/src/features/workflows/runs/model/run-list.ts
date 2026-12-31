import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowRun,
  WorkflowRunOrigin,
  WorkflowRunStatus,
  WorkflowStep,
} from '@harnesys/contracts';
import { isTerminalWorkflowRunStatus } from '@harnesys/contracts';

export const WORKFLOW_RUNS_LIST_LIMIT = 50;

export type RunListStatusFilter = WorkflowRunStatus | 'all';
export type RunListOriginFilter = WorkflowRunOrigin | 'all';
export type RunListSort = 'newest' | 'oldest';

export interface WorkflowRunListFilter {
  query?: string;
  status?: RunListStatusFilter;
  origin?: RunListOriginFilter;
  sort?: RunListSort;
}

export interface WorkflowRunsListView {
  all: WorkflowRun[];
  visible: WorkflowRun[];
  activeCount: number;
  visibleActiveCount: number;
  countsByStatus: Record<WorkflowRunStatus, number>;
}

export function workflowRunsListLimitNotice(
  loadedCount: number,
  limit = WORKFLOW_RUNS_LIST_LIMIT,
): string | null {
  if (loadedCount < limit) {
    return null;
  }
  return `Showing latest ${limit} runs; filters apply to loaded runs.`;
}

const EMPTY_STATUS_COUNTS: Record<WorkflowRunStatus, number> = {
  queued: 0,
  running: 0,
  waiting: 0,
  waiting_capacity: 0,
  paused: 0,
  completed: 0,
  failed: 0,
  cancelled: 0,
  timeout: 0,
};

function runSearchText(run: WorkflowRun): string {
  return [
    run.id,
    run.definitionId,
    run.definitionName ?? '',
    run.versionNumber === undefined ? '' : `v${run.versionNumber}`,
    run.status,
    run.origin,
    run.verdict ?? '',
    run.errorCode ?? '',
    run.error?.message ?? '',
    run.stopReason ?? '',
  ]
    .join(' ')
    .toLowerCase();
}

function matchesRunFilter(run: WorkflowRun, filter: WorkflowRunListFilter): boolean {
  if (filter.status !== undefined && filter.status !== 'all' && run.status !== filter.status) {
    return false;
  }
  if (filter.origin !== undefined && filter.origin !== 'all' && run.origin !== filter.origin) {
    return false;
  }
  const query = (filter.query ?? '').trim().toLowerCase();
  if (query.length === 0) {
    return true;
  }
  return runSearchText(run).includes(query);
}

function compareRuns(left: WorkflowRun, right: WorkflowRun, sort: RunListSort): number {
  const leftTime = Date.parse(left.createdAt);
  const rightTime = Date.parse(right.createdAt);
  const delta = (Number.isNaN(leftTime) ? 0 : leftTime) - (Number.isNaN(rightTime) ? 0 : rightTime);
  return sort === 'oldest' ? delta : -delta;
}

export function buildWorkflowRunsListView(
  runs: readonly WorkflowRun[],
  filter: WorkflowRunListFilter = {},
): WorkflowRunsListView {
  const countsByStatus: Record<WorkflowRunStatus, number> = { ...EMPTY_STATUS_COUNTS };
  let activeCount = 0;
  for (const run of runs) {
    countsByStatus[run.status] += 1;
    if (!isTerminalWorkflowRunStatus(run.status)) {
      activeCount += 1;
    }
  }
  const sort = filter.sort ?? 'newest';
  const visible = runs
    .filter((run) => matchesRunFilter(run, filter))
    .sort((left, right) => compareRuns(left, right, sort));
  let visibleActiveCount = 0;
  for (const run of visible) {
    if (!isTerminalWorkflowRunStatus(run.status)) {
      visibleActiveCount += 1;
    }
  }
  return { all: [...runs], visible, activeCount, visibleActiveCount, countsByStatus };
}

export function upsertRunInList(runs: readonly WorkflowRun[], next: WorkflowRun): WorkflowRun[] {
  const index = runs.findIndex((run) => run.id === next.id);
  if (index < 0) {
    return [next, ...runs];
  }
  const updated = [...runs];
  updated[index] = next;
  return updated;
}

export function filterStaleTerminalRuns(
  runs: readonly WorkflowRun[],
  maxCount = 200,
): WorkflowRun[] {
  if (runs.length <= maxCount) {
    return [...runs];
  }
  const sorted = [...runs].sort((left, right) => compareRuns(left, right, 'newest'));
  const active = sorted.filter((run) => !isTerminalWorkflowRunStatus(run.status));
  const terminal = sorted.filter((run) => isTerminalWorkflowRunStatus(run.status));
  const room = Math.max(0, maxCount - active.length);
  return [...active, ...terminal.slice(0, room)];
}

export interface GraphNodeListEntry {
  node: WorkflowNode;
  status: string | undefined;
}

export function filterGraphNodes(
  graph: WorkflowGraph,
  statuses: Readonly<Record<string, string | undefined>>,
  query: string,
  statusFilter: string | 'all' = 'all',
): GraphNodeListEntry[] {
  const needle = query.trim().toLowerCase();
  const entries: GraphNodeListEntry[] = [];
  for (const node of graph.nodes) {
    const status = statuses[node.id];
    if (statusFilter !== 'all' && status !== statusFilter) {
      continue;
    }
    if (needle.length > 0) {
      const haystack = [node.id, node.type, node.label ?? '', status ?? ''].join(' ').toLowerCase();
      if (!haystack.includes(needle)) {
        continue;
      }
    }
    entries.push({ node, status });
  }
  return entries;
}

export function countStepsForRun(steps: readonly WorkflowStep[]): {
  total: number;
  active: number;
  failed: number;
} {
  let active = 0;
  let failed = 0;
  for (const step of steps) {
    if (
      step.status === 'running' ||
      step.status === 'waiting' ||
      step.status === 'waiting_capacity'
    ) {
      active += 1;
    }
    if (step.status === 'failed' || step.status === 'indeterminate') {
      failed += 1;
    }
  }
  return { total: steps.length, active, failed };
}
