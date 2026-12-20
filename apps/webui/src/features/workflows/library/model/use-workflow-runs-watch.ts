import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { watchWorkflowRuns, watchWorkflowsChanged } from '@/shared/api/workflows';
import { applyWorkflowRunsWatchFrame, applyWorkflowsWatchFrame } from './workflow-watch';

/** Applies org `workflow-runs` and `workflows` watch frames directly to the query cache. */
export function useWorkflowRunsWatch(orgId: string, _workflowId?: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    const stopRuns = watchWorkflowRuns(orgId, (frame) => {
      applyWorkflowRunsWatchFrame(queryClient, orgId, frame);
    });
    const stopWorkflows = watchWorkflowsChanged(orgId, (frame) => {
      applyWorkflowsWatchFrame(queryClient, orgId, frame);
    });
    return () => {
      stopRuns();
      stopWorkflows();
    };
  }, [orgId, queryClient]);
}
