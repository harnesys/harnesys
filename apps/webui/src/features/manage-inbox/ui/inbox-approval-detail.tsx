import { useQuery } from '@tanstack/react-query';
import { approvalsQuery } from '@/entities/approval';
import { useOrgId } from '@/shared/config/location';
import { Skeleton } from '@/shared/ui/skeleton';
import { InboxCard } from './inbox-card';

export function InboxApprovalDetail({
  approvalId,
  fallbackTitle,
}: {
  approvalId: string;
  fallbackTitle?: string;
}) {
  const orgId = useOrgId() ?? '';
  const approvals = useQuery(approvalsQuery(orgId));
  if (approvals.isPending) {
    return (
      <div className="flex min-h-0 flex-col gap-3" data-testid="inbox-approval-loading">
        <Skeleton className="h-28 w-full rounded-lg" />
      </div>
    );
  }
  if (approvals.isError) {
    return (
      <p className="text-destructive text-sm" data-testid="inbox-approval-error">
        {approvals.error instanceof Error
          ? approvals.error.message
          : 'Approval details are unavailable.'}
      </p>
    );
  }
  const approval = approvals.data.items.find((item) => item.id === approvalId);
  if (!approval) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="inbox-approval-missing">
        {fallbackTitle ?? 'This approval is no longer available.'}
      </p>
    );
  }
  return (
    <div
      className="min-h-0 overflow-y-auto pr-0.5"
      data-testid={`inbox-approval-detail-${approval.id}`}
    >
      <InboxCard approval={approval} />
    </div>
  );
}
