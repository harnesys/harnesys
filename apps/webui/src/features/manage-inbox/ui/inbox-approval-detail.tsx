import { useQuery } from '@tanstack/react-query';
import { ShieldCheckIcon } from 'lucide-react';
import { approvalsQuery } from '@/entities/approval';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import { useOrgId } from '@/shared/config/location';
import { DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { Skeleton } from '@/shared/ui/skeleton';
import { ApprovalChangeDetail } from './approval-change-detail';
import { ApprovalFileDetail } from './approval-file-detail';
import { ApprovalGenericDetail } from './approval-generic-detail';
import { ApprovalShellDetail } from './approval-shell-detail';
import { ApprovalSpendDetail } from './approval-spend-detail';
import { InboxDetailShell } from './inbox-detail-shell';

export function InboxApprovalDetail({
  approvalId,
  fallbackTitle,
}: {
  approvalId: string;
  fallbackTitle?: string;
}) {
  const orgId = useOrgId() ?? '';
  const approvals = useQuery(approvalsQuery(orgId));
  const agents = useQuery(orgScopedAgentsQuery(orgId));
  if (approvals.isPending) {
    return (
      <InboxDetailShell>
        <div className="flex flex-col gap-3" data-testid="inbox-approval-loading">
          <div className="flex items-start gap-3">
            <Skeleton className="size-9 rounded-[10px]" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-3 w-44" />
            </div>
          </div>
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      </InboxDetailShell>
    );
  }
  if (approvals.isError) {
    return (
      <ApprovalUnavailable
        title="Approval unavailable"
        description={
          approvals.error instanceof Error
            ? approvals.error.message
            : 'Approval details could not be loaded.'
        }
      />
    );
  }
  const approval = approvals.data.items.find((item) => item.id === approvalId);
  if (!approval) {
    return (
      <ApprovalUnavailable
        title="Approval unavailable"
        description={fallbackTitle ?? 'This approval is no longer available.'}
      />
    );
  }
  const agentName = agents.data?.items.find((item) => item.id === approval.agentId)?.name ?? null;
  if (approval.kind === 'tool' && approval.context.tool?.name === 'shell') {
    return <ApprovalShellDetail approval={approval} agentName={agentName} />;
  }
  if (approval.kind === 'file_access' && approval.context.file) {
    return (
      <ApprovalFileDetail approval={approval} file={approval.context.file} agentName={agentName} />
    );
  }
  if (approval.kind === 'agent_change') {
    return <ApprovalChangeDetail approval={approval} agentName={agentName} />;
  }
  if (approval.kind === 'spend') {
    return <ApprovalSpendDetail approval={approval} agentName={agentName} />;
  }
  return <ApprovalGenericDetail approval={approval} agentName={agentName} />;
}

function ApprovalUnavailable({ title, description }: { title: string; description: string }) {
  return (
    <InboxDetailShell>
      <div
        className="flex flex-col items-center gap-2 py-8 text-center"
        data-testid="inbox-approval-missing"
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <ShieldCheckIcon className="size-4" aria-hidden />
        </span>
        <DialogTitle className="font-heading font-medium text-base">{title}</DialogTitle>
        <DialogDescription className="max-w-sm text-muted-foreground text-sm">
          {description}
        </DialogDescription>
      </div>
    </InboxDetailShell>
  );
}
