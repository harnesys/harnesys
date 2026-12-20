import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { watchWorkflowsChanged } from '@/shared/api/workflows';
import { applyWorkflowsWatchFrame } from './workflow-watch';

/** Applies org `workflows` watch frames directly to definition/template caches. */
export function useWorkflowsWatch(orgId: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchWorkflowsChanged(orgId, (frame) => {
      applyWorkflowsWatchFrame(queryClient, orgId, frame);
    });
  }, [orgId, queryClient]);
}
