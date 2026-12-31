import type { ArchiveWorkflowResponse } from '@harnesys/contracts';
import { apiJson } from './client';

function workflowPath(orgId: string, workflowId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}`;
}

function runPath(orgId: string, runId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/workflow-runs/${encodeURIComponent(runId)}`;
}

export function setWorkflowArchived(
  orgId: string,
  workflowId: string,
  archived: boolean,
): Promise<ArchiveWorkflowResponse> {
  const action = archived ? 'archive' : 'unarchive';
  return apiJson<ArchiveWorkflowResponse>(`${workflowPath(orgId, workflowId)}/${action}`, {
    method: 'PATCH',
  });
}

export function archiveWorkflow(
  orgId: string,
  workflowId: string,
): Promise<ArchiveWorkflowResponse> {
  return setWorkflowArchived(orgId, workflowId, true);
}

export function permanentlyDeleteWorkflow(orgId: string, workflowId: string): Promise<void> {
  return apiJson<void>(`${workflowPath(orgId, workflowId)}/permanent`, { method: 'DELETE' });
}

export function unarchiveWorkflow(
  orgId: string,
  workflowId: string,
): Promise<ArchiveWorkflowResponse> {
  return setWorkflowArchived(orgId, workflowId, false);
}

export function setWorkflowRunArchived(
  orgId: string,
  runId: string,
  archived: boolean,
): Promise<void> {
  const action = archived ? 'archive' : 'unarchive';
  return apiJson<void>(`${runPath(orgId, runId)}/${action}`, { method: 'PATCH' });
}

export function archiveWorkflowRun(orgId: string, runId: string): Promise<void> {
  return setWorkflowRunArchived(orgId, runId, true);
}

export function unarchiveWorkflowRun(orgId: string, runId: string): Promise<void> {
  return setWorkflowRunArchived(orgId, runId, false);
}

export function permanentlyDeleteWorkflowRun(orgId: string, runId: string): Promise<void> {
  return apiJson<void>(`${runPath(orgId, runId)}/permanent`, { method: 'DELETE' });
}
