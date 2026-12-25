import type {
  GetWorkflowAgentStepExecutionResponse,
  GetWorkflowLlmStepExecutionResponse,
  GetWorkflowRunResponse,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

function runPath(orgId: string, runId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/workflow-runs/${encodeURIComponent(runId)}`;
}

export const getWorkflowRun = (orgId: string, runId: string): Promise<GetWorkflowRunResponse> =>
  apiJson<GetWorkflowRunResponse>(runPath(orgId, runId));

export const getWorkflowAgentStepExecution = (
  orgId: string,
  runId: string,
  pathKey: string,
  attempt: number,
): Promise<GetWorkflowAgentStepExecutionResponse> =>
  apiJson<GetWorkflowAgentStepExecutionResponse>(
    `${runPath(orgId, runId)}/steps/${encodeURIComponent(pathKey)}/attempts/${attempt}/execution`,
  );

export const getWorkflowLlmStepExecution = (
  orgId: string,
  runId: string,
  pathKey: string,
  attempt: number,
): Promise<GetWorkflowLlmStepExecutionResponse> =>
  apiJson<GetWorkflowLlmStepExecutionResponse>(
    `${runPath(orgId, runId)}/steps/${encodeURIComponent(pathKey)}/attempts/${attempt}/llm-execution`,
  );

function queryOn<T>(queryKey: readonly unknown[], queryFn: () => Promise<T>, enabled: boolean) {
  return queryOptions({ queryKey, queryFn, enabled });
}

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

export const workflowLlmStepExecutionQueryKey = (
  orgId: string,
  runId: string,
  pathKey: string,
  attempt: number,
) => ['workflow-runs', orgId, runId, 'llm-execution', pathKey, attempt] as const;
