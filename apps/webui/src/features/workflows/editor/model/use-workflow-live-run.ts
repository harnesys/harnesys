import { isTerminalWorkflowRunStatus, type WorkflowStep } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { pickActiveWorkflowRun } from '@/features/workflows/library';
import { useRunLive } from '@/features/workflows/runs/ui/use-run-live';
import { workflowRunsQuery } from '@/shared/api/workflows';

export interface UseWorkflowLiveRunInput {
  orgId: string;
  workflowId: string;
  enabled?: boolean;
}

export interface WorkflowLiveRunState {
  runId: string | null;
  steps: readonly WorkflowStep[];
  active: boolean;
}

const INACTIVE_LIVE_RUN: WorkflowLiveRunState = {
  runId: null,
  steps: [],
  active: false,
};

/**
 * Tracks the workflow's current top-level run so the editor graph can mirror
 * live step progress. Run lists are kept fresh by `useWorkflowRunsWatch`; the
 * active run's steps come from the shared run SSE stream.
 */
export function useWorkflowLiveRun({
  orgId,
  workflowId,
  enabled = true,
}: UseWorkflowLiveRunInput): WorkflowLiveRunState {
  const active = enabled && orgId.length > 0 && workflowId.length > 0;
  const runsQuery = useQuery({
    ...workflowRunsQuery(orgId, { workflowId, rootOnly: 'true', limit: 100 }),
    enabled: active,
  });
  const listedRun = active ? pickActiveWorkflowRun(runsQuery.data) : null;
  const live = useRunLive({
    orgId,
    runId: listedRun?.id ?? '',
    enabled: active && listedRun !== null,
  });
  if (listedRun === null) {
    return INACTIVE_LIVE_RUN;
  }
  const liveRun = live.state.run?.id === listedRun.id ? live.state.run : null;
  const synchronized = liveRun !== null || listedRun.status === 'queued';
  if (!synchronized) {
    return INACTIVE_LIVE_RUN;
  }
  const run = liveRun ?? listedRun;
  if (isTerminalWorkflowRunStatus(run.status)) {
    return INACTIVE_LIVE_RUN;
  }
  return {
    runId: run.id,
    steps: liveRun === null ? [] : live.state.steps,
    active: true,
  };
}
