import type {
  ControlWorkflowRunBody,
  CreateWorkflowAmendmentBody,
  CreateWorkflowBody,
  CreateWorkflowTemplateBody,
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
import { WORKFLOW_RUN_SSE_EVENT } from '@harnesys/contracts';
import type { EventsWatchWorkflowRunsFrame } from '@harnesys/studio-shared';
import { queryOptions } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson, apiUrl } from './client';
import { eventsWatchUrl, watchEventSource } from './events';
import { authenticatedFetch } from './session';
import { readSse } from './sse-read';

export const WORKFLOW_RUNS_WATCH_TOPIC = 'workflow-runs';

function requireOrgId(orgId?: string): string {
  const resolved = orgId ?? getActiveOrgId();
  if (!resolved) {
    throw new ApiError(400, 'No active organization');
  }
  return resolved;
}

const wfBase = (orgId?: string) => `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/workflows`;
const runBase = (orgId?: string) =>
  `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/workflow-runs`;
const taskBase = (orgId?: string) =>
  `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/workflow-human-tasks`;
export const workflowsBase = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}/workflows`;
export const workflowRunsBase = (orgId: string) =>
  `/api/orgs/${encodeURIComponent(orgId)}/workflow-runs`;
export const workflowHumanTasksBase = (orgId: string) =>
  `/api/orgs/${encodeURIComponent(orgId)}/workflow-human-tasks`;
const wfPath = (orgId: string, workflowId: string) =>
  `${wfBase(orgId)}/${encodeURIComponent(workflowId)}`;
const runPath = (orgId: string, runId: string) => `${runBase(orgId)}/${encodeURIComponent(runId)}`;
const taskPath = (orgId: string, taskId: string) =>
  `${taskBase(orgId)}/${encodeURIComponent(taskId)}`;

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

export async function listWorkflows(
  orgId?: string,
  query?: ListWorkflowsQuery,
): Promise<WorkflowDefinition[]> {
  const suffix = querySuffix({ query: query?.query, tag: query?.tag, status: query?.status });
  const res = await getJson<{ items: WorkflowDefinition[] }>(`${wfBase(orgId)}${suffix}`);
  return res.items;
}
export const getWorkflow = (orgId: string, workflowId: string): Promise<WorkflowDefinition> =>
  getField<WorkflowDefinition, 'definition'>(wfPath(orgId, workflowId), 'definition');
export const createWorkflow = (
  orgId: string,
  body: CreateWorkflowBody,
): Promise<WorkflowDefinition> =>
  sendField<WorkflowDefinition, 'definition'>(wfBase(orgId), 'POST', 'definition', body);
export const updateWorkflow = (
  orgId: string,
  workflowId: string,
  body: UpdateWorkflowBody,
): Promise<WorkflowDefinition> =>
  sendField<WorkflowDefinition, 'definition'>(
    wfPath(orgId, workflowId),
    'PATCH',
    'definition',
    body,
  );
export const listWorkflowVersions = (
  orgId: string,
  workflowId: string,
): Promise<WorkflowVersion[]> =>
  getField<WorkflowVersion[], 'items'>(`${wfPath(orgId, workflowId)}/versions`, 'items');
export const getWorkflowVersion = (
  orgId: string,
  workflowId: string,
  versionId: string,
): Promise<WorkflowVersion> =>
  getField<WorkflowVersion, 'version'>(
    `${wfPath(orgId, workflowId)}/versions/${encodeURIComponent(versionId)}`,
    'version',
  );
export const publishWorkflow = (
  orgId: string,
  workflowId: string,
  body: PublishWorkflowBody = {},
): Promise<PublishWorkflowResponse> =>
  sendJson<PublishWorkflowResponse>(`${wfPath(orgId, workflowId)}/publish`, 'POST', body);
export const validateWorkflow = (
  orgId: string,
  body: ValidateWorkflowBody,
): Promise<ValidateWorkflowResponse> =>
  sendJson<ValidateWorkflowResponse>(`${wfBase(orgId)}/validate`, 'POST', body);
export const preflightWorkflow = (
  orgId: string,
  body: WorkflowPreflightBody,
): Promise<WorkflowPreflightResponse> =>
  sendJson<WorkflowPreflightResponse>(`${wfBase(orgId)}/preflight`, 'POST', body);
export async function listWorkflowTemplates(
  orgId?: string,
  query?: { query?: string; tag?: string },
): Promise<WorkflowTemplate[]> {
  const suffix = querySuffix({ query: query?.query, tag: query?.tag });
  const res = await getJson<{ items: WorkflowTemplate[] }>(`${wfBase(orgId)}/templates${suffix}`);
  return res.items;
}
export const createWorkflowTemplate = (
  orgId: string,
  body: CreateWorkflowTemplateBody,
): Promise<WorkflowTemplate> =>
  sendField<WorkflowTemplate, 'template'>(`${wfBase(orgId)}/templates`, 'POST', 'template', body);
export const instantiateWorkflowTemplate = (
  orgId: string,
  templateId: string,
  body: InstantiateWorkflowTemplateBody = {},
): Promise<WorkflowDefinition> => {
  const path = `${wfBase(orgId)}/templates/${encodeURIComponent(templateId)}/instantiate`;
  return sendField<WorkflowDefinition, 'definition'>(path, 'POST', 'definition', body);
};
export const exportWorkflow = (
  orgId: string,
  workflowId: string,
): Promise<WorkflowExportDocument> =>
  getJson<WorkflowExportDocument>(`${wfPath(orgId, workflowId)}/export`);
export const importWorkflow = (
  orgId: string,
  body: ImportWorkflowBody,
): Promise<WorkflowDefinition> =>
  sendField<WorkflowDefinition, 'definition'>(
    `${wfBase(orgId)}/import`,
    'POST',
    'definition',
    body,
  );
export const startWorkflowRun = (orgId: string, body: StartWorkflowRunBody): Promise<WorkflowRun> =>
  sendField<WorkflowRun, 'run'>(runBase(orgId), 'POST', 'run', body);
export const startIssueWorkflowRun = (
  orgId: string,
  issueId: string,
  body: StartIssueWorkflowRunBody,
): Promise<WorkflowRun> => {
  const path = `/api/orgs/${encodeURIComponent(requireOrgId(orgId))}/issues/${encodeURIComponent(issueId)}/workflow-runs`;
  return sendField<WorkflowRun, 'run'>(path, 'POST', 'run', body);
};
export async function listWorkflowRuns(
  orgId?: string,
  query?: ListWorkflowRunsQuery,
): Promise<WorkflowRun[]> {
  const suffix = querySuffix({
    workflowId: query?.workflowId,
    status: query?.status,
    origin: query?.origin,
    limit: query?.limit,
    cursor: query?.cursor,
  });
  const res = await getJson<{ items: WorkflowRun[] }>(`${runBase(orgId)}${suffix}`);
  return res.items;
}
export const getWorkflowRun = (orgId: string, runId: string): Promise<GetWorkflowRunResponse> =>
  getJson<GetWorkflowRunResponse>(runPath(orgId, runId));
export const controlWorkflowRun = (
  orgId: string,
  runId: string,
  body: ControlWorkflowRunBody,
): Promise<WorkflowRun> =>
  sendField<WorkflowRun, 'run'>(`${runPath(orgId, runId)}/control`, 'POST', 'run', body);
export const retryWorkflowRun = (
  orgId: string,
  runId: string,
  body: RetryWorkflowRunBody = {},
): Promise<WorkflowRun> =>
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
export const listWorkflowAmendments = (
  orgId: string,
  runId: string,
): Promise<WorkflowAmendment[]> =>
  getField<WorkflowAmendment[], 'items'>(`${runPath(orgId, runId)}/amendments`, 'items');
export const createWorkflowAmendment = (
  orgId: string,
  runId: string,
  body: CreateWorkflowAmendmentBody,
): Promise<WorkflowAmendment> =>
  sendField<WorkflowAmendment, 'amendment'>(
    `${runPath(orgId, runId)}/amendments`,
    'POST',
    'amendment',
    body,
  );
export async function listWorkflowHumanTasks(
  orgId?: string,
  query?: ListWorkflowHumanTasksQuery,
): Promise<WorkflowHumanTask[]> {
  const suffix = querySuffix({
    status: query?.status,
    runId: query?.runId,
    workflowId: query?.workflowId,
    limit: query?.limit,
  });
  const res = await getJson<{ items: WorkflowHumanTask[] }>(`${taskBase(orgId)}${suffix}`);
  return res.items;
}
export const respondWorkflowHumanTask = (
  orgId: string,
  taskId: string,
  body: RespondWorkflowHumanTaskBody,
): Promise<WorkflowHumanTask> =>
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
        // ignore malformed frames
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
  queryOn(workflowsQueryKey(orgId), () => listWorkflows(orgId), Boolean(orgId));
export const workflowQueryKey = (orgId: string, workflowId: string) =>
  ['workflows', orgId, workflowId] as const;
export const workflowQuery = (orgId: string, workflowId: string) =>
  queryOn(
    workflowQueryKey(orgId, workflowId),
    () => getWorkflow(orgId, workflowId),
    Boolean(orgId),
  );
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
export const workflowHumanTasksQueryKey = (orgId: string, filter?: ListWorkflowHumanTasksQuery) =>
  ['workflow-human-tasks', orgId, filter ?? {}] as const;
