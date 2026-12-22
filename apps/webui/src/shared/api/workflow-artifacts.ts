import { workflowArtifactContentPath } from '@harnesys/contracts';
import { getActiveOrgId } from './active-org';
import { ApiError, apiUrl } from './client';
import { authenticatedFetch } from './session';

function requireOrgId(orgId?: string): string {
  const resolved = orgId ?? getActiveOrgId();
  if (!resolved) {
    throw new ApiError(400, 'No active organization');
  }
  return resolved;
}

export const workflowArtifactContentUrl = (orgId: string, artifactId: string): string =>
  apiUrl(workflowArtifactContentPath(orgId, artifactId));

export async function loadWorkflowArtifactContent(
  orgId: string,
  artifactId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const resolved = requireOrgId(orgId);
  const headers = new Headers({ 'X-Org-Id': resolved });
  const url = apiUrl(workflowArtifactContentPath(resolved, artifactId));
  const response = await authenticatedFetch(url, { headers, signal });
  if (!response.ok) {
    throw new ApiError(response.status, response.statusText || 'Workflow artifact load failed');
  }
  return response.blob();
}
