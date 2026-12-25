import type { GetWorkflowLlmStepExecutionResponse } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  getWorkflowLlmStepExecution,
  workflowLlmStepExecutionQueryKey,
} from '@/shared/api/workflows';

export interface UseWorkflowLlmStepExecutionOptions {
  orgId: string;
  runId: string;
  pathKey: string;
  attempt: number;
  active: boolean;
}

export function useWorkflowLlmStepExecution({
  orgId,
  runId,
  pathKey,
  attempt,
  active,
}: UseWorkflowLlmStepExecutionOptions) {
  const resolvedAttempt = attempt > 0 ? attempt : 1;
  const query = useQuery<GetWorkflowLlmStepExecutionResponse>({
    queryKey: workflowLlmStepExecutionQueryKey(orgId, runId, pathKey, resolvedAttempt),
    queryFn: () => getWorkflowLlmStepExecution(orgId, runId, pathKey, resolvedAttempt),
    enabled: orgId.length > 0 && runId.length > 0 && pathKey.length > 0 && resolvedAttempt > 0,
    staleTime: 0,
    refetchInterval: active ? 2000 : false,
  });
  const refetch = query.refetch;
  useEffect(() => {
    if (!active) {
      void refetch();
    }
  }, [active, refetch]);
  return query;
}
