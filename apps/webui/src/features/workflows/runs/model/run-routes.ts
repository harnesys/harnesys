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
