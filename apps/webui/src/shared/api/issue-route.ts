import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';

export interface IssueRouteEntry {
  statusKey: string;
  runId: string | null;
  agentId: string | null;
  ruleId: string | null;
  outcome: string | null;
  stopReason: string | null;
  enteredAt: string;
  settledAt: string | null;
  costUsd: number | null;
}

export interface IssueRouteTotals {
  runs: number;
  costUsd: number | null;
}

export interface IssueRouteResponse {
  issueId: string;
  entries: IssueRouteEntry[];
  totals: IssueRouteTotals;
}

function requireOrgId(orgId?: string): string {
  const resolved = orgId ?? getActiveOrgId();
  if (!resolved) {
    throw new ApiError(400, 'No active organization');
  }
  return resolved;
}

function issueBase(orgId: string, issueId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/issues/${encodeURIComponent(issueId)}`;
}

export function getIssueRoute(orgId: string, issueId: string): Promise<IssueRouteResponse> {
  return apiJson<IssueRouteResponse>(`${issueBase(requireOrgId(orgId), issueId)}/route`);
}
