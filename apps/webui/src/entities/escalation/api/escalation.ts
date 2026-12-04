import type {
  CreateEscalationPolicyBody,
  EscalateIssueBody,
  EscalateIssueResponse,
  EscalationEventKind,
  EscalationPolicyPreviewResponse,
  EscalationPolicyPublic,
  EscalationSubjectKind,
  ListEscalationEventsResponse,
  ListEscalationPoliciesResponse,
  UpdateEscalationPolicyBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from '@/shared/api/client';

export interface ListEscalationEventsInput {
  subjectKind: EscalationSubjectKind;
  subjectId: string;
  limit?: number;
}

function escalationBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/escalation-policies`;
}

function eventsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/escalation-events`;
}

function issuesBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/issues`;
}

export function escalationOrgKey(orgId: string) {
  return ['escalation', orgId] as const;
}

export function escalationPoliciesQueryKey(orgId: string) {
  return [...escalationOrgKey(orgId), 'policies'] as const;
}

export function listEscalationPolicies(orgId: string) {
  return apiJson<ListEscalationPoliciesResponse>(escalationBase(orgId));
}

export function escalationPoliciesQuery(orgId: string) {
  return queryOptions({
    queryKey: escalationPoliciesQueryKey(orgId),
    queryFn: () => listEscalationPolicies(orgId),
    enabled: Boolean(orgId),
  });
}

export function createEscalationPolicy(orgId: string, body: CreateEscalationPolicyBody) {
  return apiJson<EscalationPolicyPublic>(escalationBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateEscalationPolicy(
  orgId: string,
  policyId: string,
  body: UpdateEscalationPolicyBody,
) {
  return apiJson<EscalationPolicyPublic>(
    `${escalationBase(orgId)}/${encodeURIComponent(policyId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );
}

export function deleteEscalationPolicy(orgId: string, policyId: string) {
  return apiJson<void>(`${escalationBase(orgId)}/${encodeURIComponent(policyId)}`, {
    method: 'DELETE',
  });
}

export function escalationPolicyPreviewQueryKey(orgId: string, policyId: string) {
  return [...escalationPoliciesQueryKey(orgId), policyId, 'preview'] as const;
}

export function fetchEscalationPolicyPreview(orgId: string, policyId: string) {
  return apiJson<EscalationPolicyPreviewResponse>(
    `${escalationBase(orgId)}/${encodeURIComponent(policyId)}/preview`,
  );
}

export function escalationPolicyPreviewQuery(orgId: string, policyId: string) {
  return queryOptions({
    queryKey: escalationPolicyPreviewQueryKey(orgId, policyId),
    queryFn: () => fetchEscalationPolicyPreview(orgId, policyId),
    enabled: Boolean(orgId && policyId),
  });
}

export function escalationEventsQueryKey(
  orgId: string,
  subjectKind: EscalationSubjectKind,
  subjectId: string,
) {
  return [...escalationOrgKey(orgId), 'events', subjectKind, subjectId] as const;
}

export function listEscalationEvents(orgId: string, input: ListEscalationEventsInput) {
  const search = new URLSearchParams({
    subjectKind: input.subjectKind,
    subjectId: input.subjectId,
    limit: String(input.limit ?? 50),
  });
  return apiJson<ListEscalationEventsResponse>(`${eventsBase(orgId)}?${search.toString()}`);
}

export function escalationEventsQuery(
  orgId: string,
  subjectKind: EscalationSubjectKind,
  subjectId: string,
) {
  return queryOptions({
    queryKey: escalationEventsQueryKey(orgId, subjectKind, subjectId),
    queryFn: () => listEscalationEvents(orgId, { subjectKind, subjectId, limit: 50 }),
    enabled: Boolean(orgId && subjectId),
  });
}

export function issueEscalationPreviewQueryKey(orgId: string, issueId: string) {
  return [...escalationOrgKey(orgId), 'issues', issueId, 'preview'] as const;
}

export function previewIssueEscalation(
  orgId: string,
  issueId: string,
  event?: EscalationEventKind,
) {
  const body: EscalateIssueBody = { confirm: false, ...(event === undefined ? {} : { event }) };
  return apiJson<EscalateIssueResponse>(
    `${issuesBase(orgId)}/${encodeURIComponent(issueId)}/escalate`,
    { method: 'POST', body: JSON.stringify(body) },
  ).then((response) => response.preview);
}

export function issueEscalationPreviewQuery(orgId: string, issueId: string) {
  return queryOptions({
    queryKey: issueEscalationPreviewQueryKey(orgId, issueId),
    queryFn: () => previewIssueEscalation(orgId, issueId),
    enabled: Boolean(orgId && issueId),
    staleTime: 15_000,
  });
}

export function escalateIssue(
  orgId: string,
  issueId: string,
  event?: EscalationEventKind,
  advance = false,
) {
  const body: EscalateIssueBody = {
    confirm: true,
    advance,
    ...(event === undefined ? {} : { event }),
  };
  return apiJson<EscalateIssueResponse>(
    `${issuesBase(orgId)}/${encodeURIComponent(issueId)}/escalate`,
    { method: 'POST', body: JSON.stringify(body) },
  );
}

export type { EscalationEventKind, EscalationPolicyPublic, EscalationSubjectKind };
