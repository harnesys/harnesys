import type {
  ApprovalDecisionScope,
  ApprovalKind,
  ApprovalOption,
  ApprovalPublic,
  ApprovalRule,
  ApprovalStatus,
  ApprovalSurface,
  DecideApprovalResponse,
  ListApprovalsResponse,
} from '@harnesys/contracts';
import { apiJson } from '@/shared/api/client';

export type InboxApprovalRecord = ApprovalPublic;

export interface InboxDecideInput {
  decision: ApprovalOption;
  surface: ApprovalSurface;
  note?: string;
  rule?: ApprovalRule;
  extend?: number;
  scope?: ApprovalDecisionScope;
}

export type InboxDecideResponse = DecideApprovalResponse;

function approvalsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/approvals`;
}

export function listApprovals(orgId: string): Promise<ListApprovalsResponse> {
  const search = new URLSearchParams({ limit: '200' });
  return apiJson<ListApprovalsResponse>(`${approvalsBase(orgId)}?${search.toString()}`);
}

export function getInboxApproval(orgId: string, id: string) {
  return apiJson<InboxApprovalRecord>(`${approvalsBase(orgId)}/${encodeURIComponent(id)}`);
}

export function decideInbox(orgId: string, id: string, body: InboxDecideInput) {
  return apiJson<InboxDecideResponse>(`${approvalsBase(orgId)}/${encodeURIComponent(id)}/decide`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

const approvalsQueryKey = ['approvals'] as const;

export function approvalsScopeKey(orgId: string) {
  return [...approvalsQueryKey, orgId] as const;
}

export type { ApprovalKind, ApprovalOption, ApprovalStatus, ApprovalSurface };
