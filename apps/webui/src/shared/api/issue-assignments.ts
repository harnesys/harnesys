import type {
  AssignIssueBody,
  IssueAssignmentPublic,
  IssuePublic,
  ListIssueAssignmentsResponse,
  UnassignIssueBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { ApiError, apiJson } from './client';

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

export async function listIssueAssignments(
  orgId: string,
  issueId: string,
): Promise<IssueAssignmentPublic[]> {
  const res = await apiJson<ListIssueAssignmentsResponse>(
    `${issueBase(requireOrgId(orgId), issueId)}/assignments`,
  );
  return res.items;
}

export function assignIssue(
  orgId: string,
  issueId: string,
  body: AssignIssueBody,
): Promise<IssuePublic> {
  return apiJson<{ issue: IssuePublic }>(`${issueBase(requireOrgId(orgId), issueId)}/assign`, {
    method: 'POST',
    body: JSON.stringify(body),
  }).then((res) => res.issue);
}

export function unassignIssue(
  orgId: string,
  issueId: string,
  body: UnassignIssueBody = {},
): Promise<IssuePublic> {
  return apiJson<{ issue: IssuePublic }>(`${issueBase(requireOrgId(orgId), issueId)}/unassign`, {
    method: 'POST',
    body: JSON.stringify(body),
  }).then((res) => res.issue);
}

export function issueAssignmentsQueryKey(orgId: string, issueId: string) {
  return ['orgs', orgId, 'issues', issueId, 'assignments'] as const;
}

export function issueAssignmentsQuery(orgId: string, issueId: string) {
  return queryOptions({
    queryKey: issueAssignmentsQueryKey(orgId, issueId),
    queryFn: () => listIssueAssignments(orgId, issueId),
    enabled: Boolean(orgId && issueId),
  });
}
