import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  watchWorkflowRuns,
  workflowQueryKey,
  workflowRunsQueryKey,
  workflowsQueryKey,
} from '@/shared/api/workflows';

/** Invalidate cached workflow lists/runs whenever the org `workflow-runs` topic fires. */
export function useWorkflowRunsWatch(orgId: string, workflowId?: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchWorkflowRuns(orgId, (frame) => {
      void queryClient.invalidateQueries({ queryKey: workflowRunsQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: workflowsQueryKey(orgId) });
      if (workflowId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: workflowQueryKey(orgId, workflowId) });
      }
      if (frame.workflowId) {
        void queryClient.invalidateQueries({
          queryKey: workflowQueryKey(orgId, frame.workflowId),
        });
      }
    });
  }, [orgId, queryClient, workflowId]);
}
