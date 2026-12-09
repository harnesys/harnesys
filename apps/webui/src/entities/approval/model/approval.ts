import type { ApprovalKind, ApprovalStatus } from '@harnesys/contracts';
import { APPROVAL_PARK_SOURCES } from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { approvalsScopeKey, type InboxApprovalRecord, listApprovals } from '../api/approval';

export function approvalsQuery(orgId: string) {
  return queryOptions({
    queryKey: approvalsScopeKey(orgId),
    queryFn: () => listApprovals(orgId),
    enabled: Boolean(orgId),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

const KIND_LABELS: Record<ApprovalKind, string> = {
  tool: 'Tool',
  spend: 'Spend',
  memory: 'Memory',
  question: 'Question',
  file_access: 'File access',
  agent_change: 'Agent change',
};

export function kindLabel(kind: ApprovalKind): string {
  return KIND_LABELS[kind] ?? kind;
}

const STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  denied: 'Denied',
  cancelled: 'Cancelled',
  superseded: 'Superseded',
};

export function statusLabel(status: ApprovalStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function statusTone(status: ApprovalStatus): 'wait' | 'ok' | 'danger' | 'warn' | 'off' {
  switch (status) {
    case 'pending':
      return 'wait';
    case 'approved':
      return 'ok';
    case 'denied':
      return 'danger';
    case 'cancelled':
      return 'warn';
    default:
      return 'off';
  }
}

export function deciderLabel(approval: InboxApprovalRecord): string {
  return approval.decidedByActor?.displayName ?? approval.decidedBy ?? 'system';
}

export function parksRun(approval: InboxApprovalRecord): boolean {
  return (
    approval.status === 'pending' &&
    approval.threadId !== null &&
    (APPROVAL_PARK_SOURCES as readonly string[]).includes(approval.context.source)
  );
}

export function pendingAgentChangeOf(
  items: readonly InboxApprovalRecord[] | undefined,
  threadId: string,
): InboxApprovalRecord | null {
  if (threadId === '' || items === undefined) {
    return null;
  }
  return (
    items.find(
      (item) =>
        item.status === 'pending' && item.kind === 'agent_change' && item.threadId === threadId,
    ) ?? null
  );
}

export type { InboxApprovalRecord };
