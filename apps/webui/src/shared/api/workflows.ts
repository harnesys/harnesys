import type {
  ControlWorkflowRunBody,
  CreateWorkflowAmendmentBody,
  CreateWorkflowBody,
  CreateWorkflowTemplateBody,
  GetWorkflowAgentStepExecutionResponse,
  GetWorkflowRunResponse,
  ImportWorkflowBody,
  InstantiateWorkflowTemplateBody,
  ListWorkflowHumanTasksQuery,
  ListWorkflowRunsQuery,
  ListWorkflowsQuery,
  PublishWorkflowBody,
  PublishWorkflowResponse,
  RespondWorkflowHumanTaskBody,
  RetryWorkflowRunBody,
  RetryWorkflowStepBody,
  RetryWorkflowStepResponse,
  SaveAmendmentAsVersionBody,
  SaveAmendmentAsVersionResponse,
  StartIssueWorkflowRunBody,
  StartWorkflowRunBody,
  UpdateWorkflowBody,
  ValidateWorkflowBody,
  ValidateWorkflowResponse,
  WorkflowAmendment,
  WorkflowDefinition,
  WorkflowExportDocument,
  WorkflowHumanTask,
  WorkflowPreflightBody,
  WorkflowPreflightResponse,
  WorkflowRun,
  WorkflowRunSseFrame,
  WorkflowTemplate,
  WorkflowVersion,
} from '@harnesys/contracts';
import { WORKFLOW_RUN_SSE_EVENT, workflowArtifactContentPath } from '@harnesys/contracts';
import type {
  EventsWatchWorkflowRunsFrame,
  EventsWatchWorkflowsFrame,
} from '@harnesys/studio-shared';
import { queryOptions } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson, apiUrl } from './client';
import { eventsWatchUrl, watchEventSource } from './events';
import { authenticatedFetch } from './session';
import { readSse } from './sse-read';

export const WORKFLOW_RUNS_WATCH_TOPIC = 'workflow-runs';
export const WORKFLOWS_WATCH_TOPIC = 'workflows';

function requireOrgId(orgId?: string): string {
  const resolved = orgId ?? getActiveOrgId();
  if (!resolved) {
    throw new ApiError(400, 'No active organization');
  }
  return resolved;
}

export const workflowsBase = (orgId?: string) =>
  `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/workflows`;
export const workflowRunsBase = (orgId?: string) =>
  `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/workflow-runs`;
export const workflowHumanTasksBase = (orgId?: string) =>
  `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/workflow-human-tasks`;
const wfPath = (orgId: string, workflowId: string) =>
  `${workflowsBase(orgId)}/${encodeURIComponent(workflowId)}`;
const runPath = (orgId: string, runId: string) =>
  `${workflowRunsBase(orgId)}/${encodeURIComponent(runId)}`;
const taskPath = (orgId: string, taskId: string) =>
  `${workflowHumanTasksBase(orgId)}/${encodeURIComponent(taskId)}`;

const getJson = <T>(path: string): Promise<T> => apiJson<T>(path);
const sendJson = <T>(path: string, method: string, body?: unknown): Promise<T> =>
  apiJson<T>(path, body === undefined ? { method } : { method, body: JSON.stringify(body) });
async function getField<T, K extends string>(path: string, key: K): Promise<T> {
  const res = await getJson<Record<K, T>>(path);
  return res[key];
}
async function sendField<T, K extends string>(
  path: string,
  method: string,
  key: K,
  body?: unknown,
): Promise<T> {
  const res = await sendJson<Record<K, T>>(path, method, body);
  return res[key];
}
function querySuffix(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text.length === 0 ? '' : `?${text}`;
}

export const listWorkflows = async (orgId?: string, query?: ListWorkflowsQuery) => {
  const suffix = querySuffix({ query: query?.query, tag: query?.tag, status: query?.status });
  const res = await getJson<{ items: WorkflowDefinition[] }>(`${workflowsBase(orgId)}${suffix}`);
  return res.items;
};
export const getWorkflow = (orgId: string, workflowId: string): Promise<WorkflowDefinition> =>
  getField<WorkflowDefinition, 'definition'>(wfPath(orgId, workflowId), 'definition');
export const createWorkflow = (orgId: string, body: CreateWorkflowBody) =>
  sendField<WorkflowDefinition, 'definition'>(workflowsBase(orgId), 'POST', 'definition', body);
export const updateWorkflow = (orgId: string, workflowId: string, body: UpdateWorkflowBody) =>
  sendField<WorkflowDefinition, 'definition'>(
    wfPath(orgId, workflowId),
    'PATCH',
    'definition',
    body,
  );
export const deleteWorkflow = (orgId: string, workflowId: string): Promise<void> =>
  apiJson<void>(wfPath(orgId, workflowId), { method: 'DELETE' });
export const listWorkflowVersions = (orgId: string, workflowId: string) =>
  getField<WorkflowVersion[], 'items'>(`${wfPath(orgId, workflowId)}/versions`, 'items');
export const getWorkflowVersion = (orgId: string, workflowId: string, versionId: string) =>
  getField<WorkflowVersion, 'version'>(
    `${wfPath(orgId, workflowId)}/versions/${encodeURIComponent(versionId)}`,
    'version',
  );
export const publishWorkflow = (
  orgId: string,
  workflowId: string,
  body: PublishWorkflowBody = {},
) => sendJson<PublishWorkflowResponse>(`${wfPath(orgId, workflowId)}/publish`, 'POST', body);
export const validateWorkflow = (orgId: string, body: ValidateWorkflowBody) =>
  sendJson<ValidateWorkflowResponse>(`${workflowsBase(orgId)}/validate`, 'POST', body);
export const preflightWorkflow = (orgId: string, body: WorkflowPreflightBody) =>
  sendJson<WorkflowPreflightResponse>(`${workflowsBase(orgId)}/preflight`, 'POST', body);
export const listWorkflowTemplates = async (
  orgId?: string,
  query?: { query?: string; tag?: string },
) => {
  const suffix = querySuffix({ query: query?.query, tag: query?.tag });
  const res = await getJson<{ items: WorkflowTemplate[] }>(
    `${workflowsBase(orgId)}/templates${suffix}`,
  );
  return res.items;
};
export const createWorkflowTemplate = (orgId: string, body: CreateWorkflowTemplateBody) =>
  sendField<WorkflowTemplate, 'template'>(
    `${workflowsBase(orgId)}/templates`,
    'POST',
    'template',
    body,
  );
export const instantiateWorkflowTemplate = (
  orgId: string,
  templateId: string,
  body: InstantiateWorkflowTemplateBody = {},
): Promise<WorkflowDefinition> => {
  const path = `${workflowsBase(orgId)}/templates/${encodeURIComponent(templateId)}/instantiate`;
  return sendField<WorkflowDefinition, 'definition'>(path, 'POST', 'definition', body);
};
export const exportWorkflow = (orgId: string, workflowId: string) =>
  getJson<WorkflowExportDocument>(`${wfPath(orgId, workflowId)}/export`);
export const importWorkflow = (orgId: string, body: ImportWorkflowBody) =>
  sendField<WorkflowDefinition, 'definition'>(
    `${workflowsBase(orgId)}/import`,
    'POST',
    'definition',
    body,
  );
export const startWorkflowRun = (orgId: string, body: StartWorkflowRunBody): Promise<WorkflowRun> =>
  sendField<WorkflowRun, 'run'>(workflowRunsBase(orgId), 'POST', 'run', body);
export const startIssueWorkflowRun = (
  orgId: string,
  issueId: string,
  body: StartIssueWorkflowRunBody,
): Promise<WorkflowRun> => {
  const path = `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/issues/${encodeURIComponent(issueId)}/workflow-runs`;
  return sendField<WorkflowRun, 'run'>(path, 'POST', 'run', body);
};
export const listWorkflowRuns = async (orgId?: string, query?: ListWorkflowRunsQuery) => {
  const suffix = querySuffix({
    workflowId: query?.workflowId,
    status: query?.status,
    origin: query?.origin,
    limit: query?.limit,
    cursor: query?.cursor,
  });
  const res = await getJson<{ items: WorkflowRun[] }>(`${workflowRunsBase(orgId)}${suffix}`);
  return res.items;
};
export const getWorkflowRun = (orgId: string, runId: string): Promise<GetWorkflowRunResponse> =>
  getJson<GetWorkflowRunResponse>(runPath(orgId, runId));
export const getWorkflowAgentStepExecution = (
  orgId: string,
  runId: string,
  pathKey: string,
  attempt: number,
): Promise<GetWorkflowAgentStepExecutionResponse> =>
  getJson<GetWorkflowAgentStepExecutionResponse>(
    `${runPath(orgId, runId)}/steps/${encodeURIComponent(pathKey)}/attempts/${attempt}/execution`,
  );
export const controlWorkflowRun = (orgId: string, runId: string, body: ControlWorkflowRunBody) =>
  sendField<WorkflowRun, 'run'>(`${runPath(orgId, runId)}/control`, 'POST', 'run', body);
export const retryWorkflowRun = (orgId: string, runId: string, body: RetryWorkflowRunBody = {}) =>
  sendField<WorkflowRun, 'run'>(`${runPath(orgId, runId)}/retry`, 'POST', 'run', body);
export const retryWorkflowStep = (
  orgId: string,
  runId: string,
  pathKey: string,
  body: RetryWorkflowStepBody = {},
): Promise<RetryWorkflowStepResponse> => {
  const path = `${runPath(orgId, runId)}/steps/${encodeURIComponent(pathKey)}/retry`;
  return sendJson<RetryWorkflowStepResponse>(path, 'POST', body);
};
export const listWorkflowAmendments = (orgId: string, runId: string) =>
  getField<WorkflowAmendment[], 'items'>(`${runPath(orgId, runId)}/amendments`, 'items');
export const createWorkflowAmendment = (
  orgId: string,
  runId: string,
  body: CreateWorkflowAmendmentBody,
) =>
  sendField<WorkflowAmendment, 'amendment'>(
    `${runPath(orgId, runId)}/amendments`,
    'POST',
    'amendment',
    body,
  );
export const saveAmendmentAsVersion = (
  orgId: string,
  runId: string,
  amendmentId: string,
  body: SaveAmendmentAsVersionBody = {},
) =>
  sendJson<SaveAmendmentAsVersionResponse>(
    `${runPath(orgId, runId)}/amendments/${encodeURIComponent(amendmentId)}/save-as-version`,
    'POST',
    body,
  );
export const listWorkflowHumanTasks = async (
  orgId?: string,
  query?: ListWorkflowHumanTasksQuery,
) => {
  const suffix = querySuffix({
    status: query?.status,
    runId: query?.runId,
    workflowId: query?.workflowId,
    limit: query?.limit,
  });
  const res = await getJson<{ items: WorkflowHumanTask[] }>(
    `${workflowHumanTasksBase(orgId)}${suffix}`,
  );
  return res.items;
};
export const respondWorkflowHumanTask = (
  orgId: string,
  taskId: string,
  body: RespondWorkflowHumanTaskBody,
) =>
  sendField<WorkflowHumanTask, 'task'>(`${taskPath(orgId, taskId)}/respond`, 'POST', 'task', body);

export async function getWorkflowRunEventsStream(
  orgId: string,
  runId: string,
  fromSeq?: number,
  signal?: AbortSignal,
): Promise<Response> {
  const suffix = fromSeq === undefined ? '' : `?fromSeq=${fromSeq}`;
  const headers = new Headers({ Accept: 'text/event-stream', 'X-Org-Id': requireOrgId(orgId) });
  const url = apiUrl(`${runPath(orgId, runId)}/events${suffix}`);
  const response = await authenticatedFetch(url, { method: 'GET', headers, signal });
  if (!response.ok) {
    throw new ApiError(response.status, response.statusText || 'Stream connection failed');
  }
  return response;
}
export async function* streamWorkflowRunEvents(
  response: Response,
): AsyncGenerator<WorkflowRunSseFrame> {
  for await (const frame of readSse(response)) {
    if (frame.event === WORKFLOW_RUN_SSE_EVENT) {
      yield JSON.parse(frame.data) as WorkflowRunSseFrame;
    }
  }
}
export const workflowArtifactContentUrl = (orgId: string, artifactId: string): string =>
  apiUrl(workflowArtifactContentPath(orgId, artifactId));
export async function loadWorkflowArtifactContent(
  orgId: string,
  artifactId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const resolved = requireOrgId(orgId);
  const headers = new Headers({ 'X-Org-Id': resolved });
  const url = apiUrl(workflowArtifactContentPath(resolved, artifactId));
  const response = await authenticatedFetch(url, { headers, signal });
  if (!response.ok) {
    throw new ApiError(response.status, response.statusText || 'Workflow artifact load failed');
  }
  return response.blob();
}
export function watchWorkflowRuns(
  orgId: string,
  onFrame: (frame: EventsWatchWorkflowRunsFrame) => void,
  options?: { onOpen?: () => void; onError?: () => void },
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    WORKFLOW_RUNS_WATCH_TOPIC,
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchWorkflowRunsFrame;
        if (frame.orgId === orgId) {
          onFrame(frame);
        }
      } catch {
        // malformed frames are ignored
      }
    },
    { orgId, ...options },
  );
}

export function watchWorkflowsChanged(
  orgId: string,
  onFrame: (frame: EventsWatchWorkflowsFrame) => void,
  options?: { onOpen?: () => void; onError?: () => void },
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    WORKFLOWS_WATCH_TOPIC,
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchWorkflowsFrame;
        if (frame.orgId === orgId) {
          onFrame(frame);
        }
      } catch {
        // malformed frames are ignored
      }
    },
    { orgId, ...options },
  );
}

function queryOn<T>(queryKey: readonly unknown[], queryFn: () => Promise<T>, enabled: boolean) {
  return queryOptions({ queryKey, queryFn, enabled });
}
export const workflowsQueryKey = (orgId: string) => ['workflows', orgId] as const;
export const workflowsQuery = (orgId: string) =>
  queryOptions({
    queryKey: workflowsQueryKey(orgId),
    queryFn: () => listWorkflows(orgId),
    enabled: Boolean(orgId),
    // Live updates arrive on the `workflows` watch topic; refetch on remount/focus
    // covers a dropped watch stream without adding polling.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
export const workflowQueryKey = (orgId: string, workflowId: string) =>
  ['workflows', orgId, workflowId] as const;
export const workflowQuery = (orgId: string, workflowId: string) =>
  queryOptions({
    queryKey: workflowQueryKey(orgId, workflowId),
    queryFn: () => getWorkflow(orgId, workflowId),
    enabled: Boolean(orgId),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
export const workflowVersionsQueryKey = (orgId: string, workflowId: string) =>
  ['workflows', orgId, workflowId, 'versions'] as const;
export const workflowTemplatesQueryKey = (orgId: string) =>
  ['workflows', orgId, 'templates'] as const;
export const workflowRunsQueryKey = (orgId: string, filter?: ListWorkflowRunsQuery) =>
  ['workflow-runs', orgId, filter ?? {}] as const;
export const workflowRunsQuery = (orgId: string, filter?: ListWorkflowRunsQuery) =>
  queryOn(
    workflowRunsQueryKey(orgId, filter),
    () => listWorkflowRuns(orgId, filter),
    Boolean(orgId),
  );
export const workflowRunQueryKey = (orgId: string, runId: string) =>
  ['workflow-runs', orgId, runId] as const;
export const workflowRunQuery = (orgId: string, runId: string) =>
  queryOn(workflowRunQueryKey(orgId, runId), () => getWorkflowRun(orgId, runId), Boolean(runId));
export const workflowAgentStepExecutionQueryKey = (
  orgId: string,
  runId: string,
  pathKey: string,
  attempt: number,
) => ['workflow-runs', orgId, runId, 'agent-execution', pathKey, attempt] as const;
