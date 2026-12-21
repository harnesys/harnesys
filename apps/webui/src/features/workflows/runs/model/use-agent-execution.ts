import type { GetWorkflowAgentStepExecutionResponse } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  getWorkflowAgentStepExecution,
  workflowAgentStepExecutionQueryKey,
} from '@/shared/api/workflows';

export interface UseWorkflowAgentStepExecutionOptions {
  orgId: string;
  runId: string;
  pathKey: string;
  attempt: number;
  active: boolean;
}

/**
 * Loads the agent execution details (model/tools/usage/LLM & tool calls) for a
 * single step attempt. Details are polled only while the step is still active;
 * SSE keeps the run/step cache itself up to date separately.
 */
export function useWorkflowAgentStepExecution({
  orgId,
  runId,
  pathKey,
  attempt,
  active,
}: UseWorkflowAgentStepExecutionOptions) {
  const resolvedAttempt = attempt > 0 ? attempt : 1;
  return useQuery<GetWorkflowAgentStepExecutionResponse>({
    queryKey: workflowAgentStepExecutionQueryKey(orgId, runId, pathKey, resolvedAttempt),
    queryFn: () => getWorkflowAgentStepExecution(orgId, runId, pathKey, resolvedAttempt),
    enabled: orgId.length > 0 && runId.length > 0 && pathKey.length > 0 && resolvedAttempt > 0,
    staleTime: 2_000,
    refetchInterval: active ? 2500 : false,
  });
}
