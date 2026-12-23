import type {
  GetWorkflowRunResponse,
  WorkflowHumanTask,
  WorkflowRun,
  WorkflowStep,
} from '@harnesys/contracts';
import type { EventsWatchWorkflowRunsFrame } from '@harnesys/studio-shared';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { type ListWorkflowRunsQueryInput, workflowRunQueryKey } from '@/shared/api/workflows';
import { isHumanTask, isRecord, isRunDetail } from './workflow-watch-shared';

const WORKFLOW_RUNS_KEY = 'workflow-runs';
const WORKFLOW_HUMAN_TASKS_KEY = 'workflow-human-tasks';

type CachedRunFilter = Partial<ListWorkflowRunsQueryInput>;

function runFilterOfKey(key: QueryKey): CachedRunFilter {
  const candidate = key[2];
  return isRecord(candidate) ? (candidate as CachedRunFilter) : {};
}

function runListLimitOfKey(key: QueryKey): number {
  const filter = runFilterOfKey(key);
  if (typeof filter.limit === 'number' && filter.limit > 0) {
    return filter.limit;
  }
  return key.includes('sidebar') ? 100 : 50;
}

function matchesRunFilter(run: WorkflowRun, filter: CachedRunFilter): boolean {
  if (
    filter.includeArchived !== true &&
    filter.includeArchived !== 'true' &&
    (run.archivedAt ?? null) !== null
  ) {
    return false;
  }
  if (filter.workflowId !== undefined && run.definitionId !== filter.workflowId) {
    return false;
  }
  if (filter.status !== undefined && run.status !== filter.status) {
    return false;
  }
  if (filter.origin !== undefined && run.origin !== filter.origin) {
    return false;
  }
  if (filter.rootOnly === 'true' && run.parentRunId !== null && run.parentRunId !== undefined) {
    return false;
  }
  return true;
}

function sortRuns(items: readonly WorkflowRun[]): WorkflowRun[] {
  return [...items].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
  );
}

function updateRunLists(queryClient: QueryClient, orgId: string, run: WorkflowRun): void {
  for (const query of queryClient
    .getQueryCache()
    .findAll({ queryKey: [WORKFLOW_RUNS_KEY, orgId] })) {
    if (!Array.isArray(query.state.data)) {
      continue;
    }
    const key = query.queryKey;
    const filter = runFilterOfKey(key);
    const matches = matchesRunFilter(run, filter);
    const limit = runListLimitOfKey(key);
    queryClient.setQueryData<WorkflowRun[]>(key, (current) => {
      if (!Array.isArray(current)) {
        return current;
      }
      const exists = current.some((item) => item.id === run.id);
      if (!matches) {
        return exists ? current.filter((item) => item.id !== run.id) : current;
      }
      const replaced = exists
        ? current.map((item) => (item.id === run.id ? run : item))
        : [...current, run];
      return sortRuns(replaced).slice(0, limit);
    });
  }
}

function updateRunDetailRun(
  queryClient: QueryClient,
  orgId: string,
  run: WorkflowRun,
  humanTask?: WorkflowHumanTask,
): void {
  for (const query of queryClient
    .getQueryCache()
    .findAll({ queryKey: [WORKFLOW_RUNS_KEY, orgId] })) {
    if (Array.isArray(query.state.data) || !isRunDetail(query.state.data)) {
      continue;
    }
    if (query.state.data.run.id !== run.id) {
      continue;
    }
    const key = query.queryKey;
    queryClient.setQueryData<GetWorkflowRunResponse>(key, (current) => {
      if (!isRunDetail(current) || current.run.id !== run.id) {
        return current;
      }
      return {
        ...current,
        run,
        humanTasks:
          humanTask === undefined
            ? current.humanTasks
            : upsertTaskInList(current.humanTasks, humanTask),
      };
    });
  }
}

function upsertTaskInList(
  tasks: readonly WorkflowHumanTask[],
  task: WorkflowHumanTask,
): WorkflowHumanTask[] {
  return tasks.some((item) => item.id === task.id)
    ? tasks.map((item) => (item.id === task.id ? task : item))
    : [...tasks, task];
}

/** Upserts a complete run (and optional human task) into every cached run list/detail. */
export function applyWorkflowRunUpdate(
  queryClient: QueryClient,
  orgId: string,
  run: WorkflowRun,
  humanTask?: WorkflowHumanTask,
): void {
  updateRunLists(queryClient, orgId, run);
  updateRunDetailRun(queryClient, orgId, run, humanTask);
  if (humanTask !== undefined) {
    upsertWorkflowHumanTaskInCache(queryClient, orgId, humanTask);
  }
}

export function applyWorkflowRunsWatchFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchWorkflowRunsFrame,
): void {
  if (frame.run === undefined) {
    return;
  }
  applyWorkflowRunUpdate(queryClient, orgId, frame.run, frame.humanTask);
}

/** Applies an in-flight run stream state (snapshot/events) directly to cached run detail/lists. */
export function syncWorkflowRunDetailCache(
  queryClient: QueryClient,
  orgId: string,
  runId: string,
  state: {
    run: WorkflowRun | null;
    steps: readonly WorkflowStep[];
    humanTasks: readonly WorkflowHumanTask[];
  },
): void {
  const key = workflowRunQueryKey(orgId, runId);
  if (queryClient.getQueryData<GetWorkflowRunResponse>(key) !== undefined) {
    queryClient.setQueryData<GetWorkflowRunResponse>(key, (current) => {
      if (!isRunDetail(current) || current.run.id !== runId) {
        return current;
      }
      return {
        ...current,
        ...(state.run === null ? {} : { run: state.run }),
        steps: [...state.steps],
        humanTasks: [...state.humanTasks],
      };
    });
  }
  if (state.run !== null) {
    updateRunLists(queryClient, orgId, state.run);
  }
}

export function upsertWorkflowStepInRunCache(
  queryClient: QueryClient,
  orgId: string,
  runId: string,
  step: WorkflowStep,
): void {
  const key = workflowRunQueryKey(orgId, runId);
  if (queryClient.getQueryData<GetWorkflowRunResponse>(key) === undefined) {
    return;
  }
  queryClient.setQueryData<GetWorkflowRunResponse>(key, (current) => {
    if (!isRunDetail(current) || current.run.id !== runId) {
      return current;
    }
    const exists = current.steps.some(
      (entry) => entry.id === step.id || entry.pathKey === step.pathKey,
    );
    const steps = exists
      ? current.steps.map((entry) =>
          entry.id === step.id || entry.pathKey === step.pathKey ? step : entry,
        )
      : [...current.steps, step];
    return { ...current, steps };
  });
}

export function upsertWorkflowHumanTaskInCache(
  queryClient: QueryClient,
  orgId: string,
  task: WorkflowHumanTask,
): void {
  for (const query of queryClient
    .getQueryCache()
    .findAll({ queryKey: [WORKFLOW_HUMAN_TASKS_KEY, orgId] })) {
    const data = query.state.data;
    if (Array.isArray(data)) {
      const key = query.queryKey;
      queryClient.setQueryData<WorkflowHumanTask[]>(key, (current) =>
        Array.isArray(current) ? upsertTaskInList(current, task) : current,
      );
      continue;
    }
    if (isHumanTask(data) && data.id === task.id) {
      queryClient.setQueryData(query.queryKey, task);
    }
  }
}

/** Updates a human task in both its run detail cache and human-task caches (mutation response). */
export function applyWorkflowHumanTaskToRunCache(
  queryClient: QueryClient,
  orgId: string,
  runId: string,
  task: WorkflowHumanTask,
): void {
  const key = workflowRunQueryKey(orgId, runId);
  if (queryClient.getQueryData<GetWorkflowRunResponse>(key) !== undefined) {
    queryClient.setQueryData<GetWorkflowRunResponse>(key, (current) => {
      if (!isRunDetail(current) || current.run.id !== runId) {
        return current;
      }
      return { ...current, humanTasks: upsertTaskInList(current.humanTasks, task) };
    });
  }
  upsertWorkflowHumanTaskInCache(queryClient, orgId, task);
}
