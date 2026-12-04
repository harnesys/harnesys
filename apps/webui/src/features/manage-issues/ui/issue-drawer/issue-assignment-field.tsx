import type { IssueAssignmentPublic } from '@harnesys/contracts';
import type { IssueRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { HistoryIcon, UserRoundIcon } from 'lucide-react';
import { ActorAvatar, ActorKindBadge } from '@/entities/actor';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { issueAssignmentsQuery } from '@/shared/api';
import { formatDateTime, formatFullDate } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { type DispatchTone, dispatchLine } from '../../model/issue-assignment';

export function IssueAssignmentField({
  orgId,
  issue,
  readOnly,
  onOpenPicker,
}: {
  orgId: string;
  issue: IssueRecord;
  readOnly: boolean;
  onOpenPicker: () => void;
}) {
  const timeZone = useOrgTimeZone();
  const ledger = useQuery(issueAssignmentsQuery(orgId, issue.id));
  const dispatch = dispatchLine(issue);
  return (
    <div className="space-y-1.5" data-testid={`issue-assignment-${issue.id}`}>
      <div className="flex items-center justify-between gap-2">
        <Label className="font-medium text-muted-foreground text-xs">Assignee</Label>
        <div className="flex items-center gap-0.5">
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-foreground"
                  title="Assignment history"
                  aria-label="Assignment history"
                />
              }
            >
              <HistoryIcon className="size-3.5" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-2">
              <AssignmentHistory
                items={ledger.data ?? []}
                pending={ledger.isPending}
                failed={ledger.isError}
                timeZone={timeZone}
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-md border px-2 py-1.5">
        {issue.assignee ? (
          <>
            <ActorAvatar actor={issue.assignee} size="sm" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-xs">{issue.assignee.displayName}</span>
                <ActorKindBadge kind={issue.assignee.kind} />
              </span>
              <span
                className={cn('truncate text-[10px]', dispatchToneClass(dispatch.tone))}
                data-testid={`issue-dispatch-${issue.id}`}
              >
                {dispatch.text}
              </span>
              {dispatch.retryAt ? (
                <span className="truncate text-[10px] text-muted-foreground/70">
                  retry {formatDateTime(dispatch.retryAt, timeZone)}
                </span>
              ) : null}
            </span>
          </>
        ) : (
          <>
            <UserRoundIcon className="size-4 shrink-0 text-muted-foreground/40" />
            <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">
              Unassigned
            </span>
          </>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={readOnly}
          data-testid={`issue-assign-open-${issue.id}`}
          onClick={onOpenPicker}
        >
          {issue.assignee ? 'Change' : 'Assign'}
        </Button>
      </div>
      {issue.assignedBy ? (
        <p className="text-[10px] text-muted-foreground">
          Assigned by {issue.assignedBy.displayName}
          {issue.assignedAt ? ` at ${formatFullDate(issue.assignedAt, timeZone)}` : ''}
        </p>
      ) : null}
    </div>
  );
}

function dispatchToneClass(tone: DispatchTone): string {
  if (tone === 'blocked') {
    return 'text-destructive';
  }
  return tone === 'agent' ? 'text-status-info' : 'text-muted-foreground';
}

function AssignmentHistory({
  items,
  pending,
  failed,
  timeZone,
}: {
  items: IssueAssignmentPublic[];
  pending: boolean;
  failed: boolean;
  timeZone: string;
}) {
  if (pending) {
    return <p className="px-1 py-2 text-muted-foreground text-xs">Loading history…</p>;
  }
  if (failed) {
    return <p className="px-1 py-2 text-destructive text-xs">Could not load assignment history.</p>;
  }
  if (items.length === 0) {
    return <p className="px-1 py-2 text-muted-foreground text-xs">No assignment changes yet.</p>;
  }
  return (
    <ol className="flex max-h-72 flex-col gap-2 overflow-y-auto">
      {[...items].reverse().map((item) => (
        <li key={item.id} className="flex flex-col gap-0.5 border-border/40 border-b pb-1.5">
          <span className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
            <span className="text-muted-foreground">{item.from?.displayName ?? 'Unassigned'}</span>
            <span className="text-muted-foreground/60">→</span>
            <span className="font-medium">{item.to?.displayName ?? 'Unassigned'}</span>
            <span className="rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground uppercase">
              {item.reason}
            </span>
          </span>
          <span className="text-[10px] text-muted-foreground">
            {item.by ? `by ${item.by.displayName} · ` : ''}
            {formatFullDate(item.createdAt, timeZone)}
          </span>
          {item.note ? (
            <span className="break-words text-[10px] text-muted-foreground italic">
              {item.note}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
