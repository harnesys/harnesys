import type { ApprovalOption } from '@harnesys/contracts';
import type { InboxApprovalRecord } from '@/entities/approval';
import { alert } from '@/shared/services/overlay';

const DECISION_LABELS: Record<ApprovalOption, string> = {
  approve: 'Approve',
  approve_once: 'Approve once',
  deny: 'Deny',
  block_path: 'Block path',
  close: 'Close now',
};

export function confirmDecision(
  approval: InboxApprovalRecord,
  decision: ApprovalOption,
): Promise<boolean> {
  const label = DECISION_LABELS[decision];
  const destructive = decision === 'deny' || decision === 'block_path';
  return alert.confirm({
    title: `${label} this request?`,
    description: approval.question,
    confirmText: label,
    variant: destructive ? 'destructive' : 'default',
    testId: 'inbox-decide-confirm',
  });
}
