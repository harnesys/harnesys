import type {
  GetWorkflowRunResponse,
  ListWorkflowRunsQuery,
  WorkflowDefinition,
  WorkflowHumanTask,
  WorkflowRun,
  WorkflowStep,
  WorkflowTemplate,
  WorkflowVersion,
} from '@harnesys/contracts';
import type {
  EventsWatchWorkflowRunsFrame,
  EventsWatchWorkflowsFrame,
  EventsWatchWorkflowsFrameAction,
} from '@harnesys/studio-shared';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import {
  workflowQueryKey,
  workflowRunQueryKey,
  workflowsQueryKey,
  workflowTemplatesQueryKey,
  workflowVersionsQueryKey,
} from '@/shared/api/workflows';

const WORKFLOW_RUNS_KEY = 'workflow-runs';
const WORKFLOW_HUMAN_TASKS_KEY = 'workflow-human-tasks';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isWorkflowVersion(value: unknown): value is WorkflowVersion {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.versionNumber === 'number' &&
    isRecord(value.spec)
  );
}

function isRunDetail(value: unknown): value is GetWorkflowRunResponse {
  return (
    isRecord(value) &&
    isRecord(value.run) &&
    typeof value.run.id === 'string' &&
    Array.isArray(value.steps)
  );
}

function isHumanTask(value: unknown): value is WorkflowHumanTask {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.runId === 'string' &&
    typeof value.status === 'string'
  );
}

function sortDefinitions(items: readonly WorkflowDefinition[]): WorkflowDefinition[] {
  return [...items].sort(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id),
  );
}

function sortVersions(items: readonly WorkflowVersion[]): WorkflowVersion[] {
  return [...items].sort((left, right) => right.versionNumber - left.versionNumber);
}

function sortTemplates(items: readonly WorkflowTemplate[]): WorkflowTemplate[] {
  return [...items].sort((left, right) => {
    if (left.source !== right.source) {
      return left.source === 'bundled' ? -1 : 1;
    }
    return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
  });
}

/** Applies a complete definition/template watch frame directly to the query cache. */
export function applyWorkflowsWatchFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  if (frame.kind === 'template') {
    applyTemplateFrame(queryClient, orgId, frame);
    return;
  }
  applyDefinitionFrame(queryClient, orgId, frame);
}

function applyDefinitionFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  const workflowId = frame.workflowId ?? frame.definition?.id;
  if (workflowId === undefined) {
    return;
  }
  const removed = frame.action === 'deleted' || frame.action === 'archived';
  const listKey = workflowsQueryKey(orgId);
  if (queryClient.getQueryData<WorkflowDefinition[]>(listKey) !== undefined) {
    queryClient.setQueryData<WorkflowDefinition[]>(listKey, (current) => {
      if (!Array.isArray(current)) {
        return current;
      }
      if (removed) {
        return current.filter((item) => item.id !== workflowId);
      }
      const definition = frame.definition;
      if (definition === undefined) {
        return current;
      }
      const next = current.some((item) => item.id === definition.id)
        ? current.map((item) => (item.id === definition.id ? definition : item))
        : [definition, ...current];
      return sortDefinitions(next);
    });
  }
  if (frame.action === 'deleted') {
    if (queryClient.getQueryData(workflowQueryKey(orgId, workflowId)) !== undefined) {
      queryClient.removeQueries({ queryKey: workflowQueryKey(orgId, workflowId), exact: true });
    }
    if (queryClient.getQueryData(workflowVersionsQueryKey(orgId, workflowId)) !== undefined) {
      queryClient.removeQueries({
        queryKey: workflowVersionsQueryKey(orgId, workflowId),
        exact: true,
      });
    }
    return;
  }
  if (frame.definition !== undefined) {
    queryClient.setQueryData(workflowQueryKey(orgId, workflowId), frame.definition);
  }
  applyVersionsFrame(queryClient, orgId, workflowId, frame);
}

function applyVersionsFrame(
  queryClient: QueryClient,
  orgId: string,
  workflowId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  const replacements = frame.versions;
  const candidates = replacements ?? [
    frame.version,
    frame.definition?.draft,
    frame.definition?.activeVersion,
  ];
  const upserts: WorkflowVersion[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!isWorkflowVersion(candidate) || seen.has(candidate.id)) {
      continue;
    }
    seen.add(candidate.id);
    upserts.push(candidate);
  }
  if (replacements === undefined && upserts.length === 0) {
    return;
  }
  const listKey = workflowVersionsQueryKey(orgId, workflowId);
  if (queryClient.getQueryData<WorkflowVersion[]>(listKey) !== undefined) {
    queryClient.setQueryData<WorkflowVersion[]>(listKey, (current) => {
      if (!Array.isArray(current)) {
        return current;
      }
      if (replacements !== undefined) {
        return sortVersions(replacements);
      }
      let next = current;
      for (const version of upserts) {
        next = next.some((item) => item.id === version.id)
          ? next.map((item) => (item.id === version.id ? version : item))
          : [...next, version];
      }
      return sortVersions(next);
    });
  }
  const byId = new Map(upserts.map((version) => [version.id, version] as const));
  for (const query of queryClient.getQueryCache().findAll({ queryKey: listKey })) {
    if (query.queryKey.length === listKey.length) {
      continue;
    }
    const data = query.state.data;
    if (!isWorkflowVersion(data)) {
      continue;
    }
    const next = byId.get(data.id);
    if (next !== undefined) {
      queryClient.setQueryData(query.queryKey, next);
    }
  }
}

function applyTemplateFrame(
  queryClient: QueryClient,
  orgId: string,
  frame: EventsWatchWorkflowsFrame,
): void {
  const templateId = frame.templateId ?? frame.template?.id;
  if (templateId === undefined) {
    return;
  }
  for (const query of queryClient
    .getQueryCache()
    .findAll({ queryKey: workflowTemplatesQueryKey(orgId) })) {
    if (!Array.isArray(query.state.data)) {
      continue;
    }
    const key = query.queryKey;
    queryClient.setQueryData<WorkflowTemplate[]>(key, (current) => {
      if (!Array.isArray(current)) {
        return current;
      }
      if (frame.action === 'template_deleted') {
        return current.filter((item) => item.id !== templateId);
      }
      const template = frame.template;
      if (template === undefined) {
        return current;
      }
      const next = current.some((item) => item.id === template.id)
        ? current.map((item) => (item.id === template.id ? template : item))
        : [...current, template];
      return sortTemplates(next);
    });
  }
}

export function applyWorkflowDefinitionMutation(
  queryClient: QueryClient,
  orgId: string,
  definition: WorkflowDefinition,
  options?: {
    action?: EventsWatchWorkflowsFrameAction;
    version?: WorkflowVersion;
    versions?: WorkflowVersion[];
  },
): void {
  applyWorkflowsWatchFrame(queryClient, orgId, {
    orgId,
    kind: 'definition',
    action: options?.action ?? 'updated',
    workflowId: definition.id,
    definition,
    ...(options?.version === undefined ? {} : { version: options.version }),
    ...(options?.versions === undefined ? {} : { versions: options.versions }),
    updatedAt: definition.updatedAt,
  });
}

export function applyWorkflowDeletedMutation(
  queryClient: QueryClient,
  orgId: string,
  workflowId: string,
  updatedAt: string = new Date().toISOString(),
): void {
  applyWorkflowsWatchFrame(queryClient, orgId, {
    orgId,
    kind: 'definition',
    action: 'deleted',
    workflowId,
    updatedAt,
  });
}

export function applyWorkflowTemplateMutation(
  queryClient: QueryClient,
  orgId: string,
  template: WorkflowTemplate,
): void {
  applyWorkflowsWatchFrame(queryClient, orgId, {
    orgId,
    kind: 'template',
    action: 'template_created',
    templateId: template.id,
    template,
    updatedAt: template.updatedAt ?? new Date().toISOString(),
  });
}

type CachedRunFilter = Partial<ListWorkflowRunsQuery>;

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
