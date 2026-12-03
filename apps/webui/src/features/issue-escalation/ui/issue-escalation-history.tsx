import type { EscalationEventPublic } from '@harnesys/contracts';
import { useState } from 'react';
import {
  escalationActionKindLabel,
  escalationEventStateLabel,
  escalationEventStateTone,
} from '@/entities/escalation';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Skeleton } from '@/shared/ui/skeleton';
import { useIssueEscalationEvents } from '../model/use-issue-escalation';

const COLLAPSED_COUNT = 5;

export function IssueEscalationHistory({ orgId, issueId }: { orgId: string; issueId: string }) {
  const events = useIssueEscalationEvents(orgId, issueId);
  const [showAll, setShowAll] = useState(false);
  const rows = events.data?.items ?? [];
  const visible = showAll ? rows : rows.slice(0, COLLAPSED_COUNT);
  return (
    <div className="flex flex-col gap-2" data-testid="issue-escalation-history">
      <div className="flex items-baseline gap-2">
        <p className="font-medium text-xs">Escalation history</p>
        <span className="text-[11px] text-muted-foreground">{rows.length}</span>
      </div>
      {events.isPending ? <Skeleton className="h-14 rounded-md" /> : null}
      {events.isError ? (
        <p className="text-destructive text-xs">
          {events.error instanceof Error
            ? events.error.message
            : 'Could not load escalation history'}
        </p>
      ) : null}
      {events.data && rows.length === 0 ? (
        <p className="text-muted-foreground text-xs leading-snug">
          No escalation events yet. The first fired notify, assign or status step for this issue
          appears here.
        </p>
      ) : null}
      {visible.length > 0 ? (
        <ol className="flex flex-col gap-1.5">
          {visible.map((event) => (
            <li
              key={event.id}
              className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border/40 px-2 py-1.5"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] text-muted-foreground">
                  STEP {event.stepPosition + 1}
                </span>
                <span className="text-xs">{escalationActionKindLabel(event.actionKind)}</span>
                <RowChip tone={escalationEventStateTone(event.state)}>
                  {escalationEventStateLabel(event.state)}
                </RowChip>
                <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                  {relativeTimeText(event.claimedAt)}
                </span>
              </div>
              <p className="min-w-0 break-words text-[11px] text-muted-foreground leading-snug">
                {event.policyName}
                {detailText(event) ? ` · ${detailText(event)}` : ''}
              </p>
              {event.lastError ? (
                <p className="text-[11px] text-destructive leading-snug">{event.lastError}</p>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {rows.length > COLLAPSED_COUNT ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="self-start text-muted-foreground"
          onClick={() => setShowAll((value) => !value)}
        >
          {showAll ? 'Show recent' : `Show all ${rows.length}`}
        </Button>
      ) : null}
    </div>
  );
}

function detailText(event: EscalationEventPublic): string {
  if (event.detail === null) {
    return '';
  }
  if (event.detail === 'same-assignee') {
    return 'Skipped: already assigned to that actor';
  }
  if (event.detail === 'same-status') {
    return 'Skipped: status already set';
  }
  if (event.detail.startsWith('assigned:')) {
    return 'Assigned to the target actor';
  }
  if (event.detail.startsWith('notified:')) {
    return 'Notification delivered';
  }
  if (event.detail.startsWith('status:')) {
    return `Status set to ${event.detail.slice('status:'.length)}`;
  }
  return event.detail;
}
