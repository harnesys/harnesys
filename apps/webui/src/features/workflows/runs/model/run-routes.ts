import type { WorkflowDrillStep } from '@/features/workflows/common';

/** Standard route for the run page; UI-ED owns route wiring. */
export function workflowRunPath(orgId: string, workflowId: string, runId: string): string {
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}`;
}

export function workflowRunsPath(orgId: string, workflowId?: string): string {
  if (workflowId === undefined) {
    return `/o/${encodeURIComponent(orgId)}/workflows`;
  }
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}/runs`;
}

/** Destination for the run page back button, based on where the run was opened from. */
export function workflowRunBackPath(
  orgId: string,
  workflowId: string,
  from?: string | null,
): string {
  if (from === 'library-runs') {
    return `${workflowRunsPath(orgId)}?tab=runs`;
  }
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}?tab=runs`;
}

export interface WorkflowOpenNodeTarget {
  nodeId: string;
  drillPath: readonly WorkflowDrillStep[];
}
