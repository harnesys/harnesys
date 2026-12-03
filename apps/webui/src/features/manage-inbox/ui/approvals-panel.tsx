import { useEffect } from 'react';
import type { InboxApprovalRecord } from '@/entities/approval';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/shared/ui/empty';
import { Skeleton } from '@/shared/ui/skeleton';
import { useApprovals } from '../model/use-approvals';
import { InboxCard } from './inbox-card';

export function ApprovalsPanel({ selectedApprovalId }: { selectedApprovalId: string | null }) {
  const approvals = useApprovals();
  const all = approvals.data?.items ?? [];
  const pending = all.filter((item) => item.status === 'pending');
  const history = all
    .filter((item) => item.status !== 'pending')
    .sort((left, right) =>
      (right.decidedAt ?? right.createdAt).localeCompare(left.decidedAt ?? left.createdAt),
    );
  useEffect(() => {
    if (!selectedApprovalId || approvals.isPending) {
      return;
    }
    document.getElementById(`approval-${selectedApprovalId}`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedApprovalId, approvals.isPending]);
  if (approvals.isPending) {
    return (
      <div className="flex flex-col gap-3" data-testid="inbox-approvals-loading">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-28 rounded-lg" />
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <ApprovalSection
        title="Pending"
        rows={pending}
        selectedApprovalId={selectedApprovalId}
        emptyTitle="No pending approvals"
        emptyDescription="When an agent parks on a gate, its approval request lands here."
      />
      <ApprovalSection
        title="History"
        rows={history}
        selectedApprovalId={selectedApprovalId}
        emptyTitle="No decisions yet"
        emptyDescription="Approved and denied requests are kept here."
      />
    </div>
  );
}

function ApprovalSection({
  title,
  rows,
  selectedApprovalId,
  emptyTitle,
  emptyDescription,
}: {
  title: string;
  rows: InboxApprovalRecord[];
  selectedApprovalId: string | null;
  emptyTitle: string;
  emptyDescription: string;
}) {
  return (
    <section className="flex flex-col gap-3" data-testid={`inbox-approvals-${title.toLowerCase()}`}>
      <header className="flex items-baseline gap-2">
        <h2 className="font-medium text-sm">{title}</h2>
        <span className="text-muted-foreground text-xs">{rows.length}</span>
      </header>
      {rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{emptyTitle}</EmptyTitle>
            <EmptyDescription>{emptyDescription}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        rows.map((item) => (
          <div
            key={item.id}
            id={`approval-${item.id}`}
            className={
              selectedApprovalId === item.id
                ? 'rounded-lg ring-2 ring-ring ring-offset-2'
                : undefined
            }
          >
            <InboxCard approval={item} />
          </div>
        ))
      )}
    </section>
  );
}
