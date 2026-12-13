import type { ActorRef } from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord, IssueRecord } from '@harnesys/studio-shared';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CalendarIcon,
  CircleSlashIcon,
  ClockIcon,
  FlagIcon,
  FolderIcon,
  MessageSquareIcon,
  PaperclipIcon,
  SquareKanbanIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ActorAvatar } from '@/entities/actor';
import { useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { issueCode, statusOf } from '../model/board-columns';
import { issueWaitingForFreeRun } from '../model/issue-assignment';
import { useIssueDrawerStore } from '../model/issue-drawer.store';
import {
  formatIssueDateTime,
  ISSUE_PRIORITY_OPTIONS,
  issueTypeIcon,
  priorityMeta,
} from '../model/issue-meta';
import { capacityWaitReason, issueReason } from '../model/issue-reasons';
import {
  failedLastRun,
  failedRunLabel,
  type IssueCardTone,
  issueCardTone,
} from '../model/issue-runs';
import { archiveIssue, setIssuePriority } from '../model/issues';
import { useOpenIssueThread } from '../model/use-open-issue-thread';
import { useSourceFileDrop } from '../model/use-source-file-drop';

const CARD_TONE_CLASSES: Record<IssueCardTone, string> = {
  live: 'border-live/60 bg-live/5 ring-1 ring-live',
  warn: 'border-status-warn/50 bg-status-warn/5 ring-1 ring-status-warn/50',
  danger: 'border-destructive/50 bg-destructive/5 ring-1 ring-destructive/40',
};

export function IssueCard({
  issue,
  statuses,
  labels,
  orgId,
  ruleMatched,
  onDragStart,
}: {
  issue: IssueRecord;
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  orgId: string;
  ruleMatched: boolean;
  onDragStart: () => void;
}) {
  const timeZone = useOrgTimeZone();
  const assignee = issue.assignee;
  const issueThreadIds = useThreadStore(
    useShallow((state) =>
      state.items.filter((item) => item.issueId === issue.id).map((item) => item.id),
    ),
  );
  const thread = useThreadStore((state) => state.items.find((item) => item.issueId === issue.id));
  const sessionRunning = useSessionStore((s) =>
    issueThreadIds.some((threadId) => Boolean(s.activeRuns[threadId])),
  );
  const tone = issueCardTone(issue, issue.dispatch?.kind === 'agent' && sessionRunning);
  const running = tone === 'live';
  const waiting = issueWaitingForFreeRun(issue);
  const capacityWait = capacityWaitReason(issueReason(issue));
  const failedRun = running ? null : failedLastRun(issue);
  const openIssueThread = useOpenIssueThread();
  const openDrawer = useIssueDrawerStore((state) => state.openIssue);
  const priority = priorityMeta(issue.priority);
  const status = statusOf(statuses, issue.statusKey);
  const cardLabels = labels.filter((label) => issue.labels.includes(label.id));
  const sourceDrop = useSourceFileDrop(orgId, issue.id);
  const archived = issue.archivedAt !== null;
  return (
    <li
      className={cn(
        'group/card relative rounded-lg transition-shadow',
        sourceDrop.dropping && 'bg-live/10 ring-1 ring-live',
      )}
      data-testid={`issue-card-${issue.id}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', `issue:${issue.id}`);
        event.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={(event) => {
        event.dataTransfer.clearData();
      }}
      onDragOver={sourceDrop.onDragOver}
      onDragLeave={sourceDrop.onDragLeave}
      onDrop={sourceDrop.onDrop}
    >
      <button
        type="button"
        className={cn(
          'w-full cursor-pointer rounded-lg border bg-card p-3 text-left shadow-xs transition-all duration-150 hover:bg-accent/30',
          tone === null ? null : CARD_TONE_CLASSES[tone],
        )}
        data-testid={`issue-card-open-${issue.id}`}
        data-running={running ? 'true' : 'false'}
        onClick={(event) => {
          const threadChip = (event.target as HTMLElement).closest('[data-thread-chip]');
          if (thread && threadChip) {
            openIssueThread(thread.id, thread.agentId ?? '');
            return;
          }
          openDrawer(issue.id);
        }}
      >
        <span className="flex items-center gap-2">
          <span className="shrink-0 text-muted-foreground">{issueTypeIcon(issue.type)}</span>
          <span className="font-mono text-[10px] text-muted-foreground uppercase">
            {issueCode(issue.id)}
          </span>
          <span
            className={cn(
              'ml-auto size-2 shrink-0 rounded-full opacity-80 transition-opacity group-hover/card:opacity-0',
              priority.dot,
            )}
            title={`Priority: ${priority.label}`}
          />
          <span
            className="ml-1 size-1.5 shrink-0 rounded-full transition-opacity group-hover/card:opacity-0"
            style={{ backgroundColor: status?.color ?? '#94a3b8' }}
            title={status?.label ?? issue.statusKey}
          />
        </span>
        <span className="wrap-break-word mt-1.5 block font-medium text-foreground text-sm leading-snug">
          {issue.title}
        </span>
        {failedRun ? (
          <span
            className="mt-1.5 flex w-fit items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive"
            title={failedRun.stopReason ?? 'The last agent run did not finish successfully'}
            data-testid={`issue-run-failed-${issue.id}`}
          >
            <TriangleAlertIcon className="size-3 shrink-0" />
            Last run {failedRunLabel(failedRun.outcome)}
          </span>
        ) : null}
        {waiting || capacityWait !== null ? (
          <span
            className="mt-1.5 flex w-fit items-center gap-1 rounded bg-status-warn/10 px-1.5 py-0.5 text-[10px] text-status-warn"
            data-testid={`issue-waiting-${issue.id}`}
          >
            <ClockIcon className="size-3 shrink-0" />
            {capacityWait ?? (
              <>
                Waiting for a free run
                {issue.retryAt ? ` — retry ${formatDateTime(issue.retryAt, timeZone)}` : null}
              </>
            )}
          </span>
        ) : null}
        {cardLabels.length > 0 ? (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {cardLabels.map((label) => (
              <Badge
                key={label.id}
                variant="outline"
                className="gap-1 rounded-md border-none px-1.5 py-0 font-medium text-[10px]"
                style={{
                  backgroundColor: `${label.color}1f`,
                  borderColor: `${label.color}33`,
                  color: label.color,
                }}
              >
                <span
                  className="size-1 shrink-0 rounded-full"
                  style={{ backgroundColor: label.color }}
                />
                {label.title}
              </Badge>
            ))}
          </span>
        ) : null}
        <span className="mt-2 flex items-center justify-between gap-2 border-t pt-2">
          <span className="flex min-w-0 items-center gap-1.5">
            <AssigneeMark assignee={assignee} />
            {!ruleMatched && status?.category === 'started' ? (
              <span
                className="flex shrink-0"
                title="No rule for this status — agent won't start automatically"
              >
                <CircleSlashIcon
                  className="size-3.5 shrink-0 text-status-warn"
                  data-testid={`issue-no-rule-${issue.id}`}
                />
              </span>
            ) : null}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {issue.sourceId ? (
              <span
                className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground"
                title="Source linked"
                data-testid={`issue-vcs-mark-${issue.id}`}
              >
                <FolderIcon className="size-3" />
              </span>
            ) : null}
            {issue.dueDate ? (
              <span className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground">
                <CalendarIcon className="size-3" />
                {formatIssueDateTime(issue.dueDate, timeZone)}
              </span>
            ) : null}
            {issue.attachmentCount ? (
              <span
                className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground"
                title={`Attachments: ${issue.attachmentCount}`}
              >
                <PaperclipIcon className="size-3" />
                {issue.attachmentCount}
              </span>
            ) : null}
            {issue.commentCount ? (
              <span
                className="flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground"
                title={`Comments: ${issue.commentCount}`}
                data-testid={`issue-comments-${issue.id}`}
              >
                <MessageSquareIcon className="size-3" />
                {issue.commentCount}
              </span>
            ) : null}
            {thread ? (
              <span
                data-thread-chip=""
                className="flex shrink-0 cursor-pointer items-center"
                title="Open working thread"
                data-testid={`issue-thread-${issue.id}`}
              >
                <SquareKanbanIcon className="size-3 text-status-warn/90" />
              </span>
            ) : null}
          </span>
        </span>
      </button>
      <span className="absolute top-1.5 right-1.5 z-10 flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 has-[[data-open]]:opacity-100">
        <PriorityQuickPick issue={issue} orgId={orgId} />
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          title={archived ? 'Restore issue' : 'Archive issue'}
          data-testid={`issue-card-archive-${issue.id}`}
          onClick={(event) => {
            event.stopPropagation();
            void archiveIssue(orgId, issue.id, !archived);
          }}
        >
          {archived ? (
            <ArchiveRestoreIcon className="size-3.5" />
          ) : (
            <ArchiveIcon className="size-3.5" />
          )}
          <span className="sr-only">{archived ? 'Restore issue' : 'Archive issue'}</span>
        </Button>
      </span>
    </li>
  );
}

function AssigneeMark({ assignee }: { assignee: ActorRef | null }) {
  if (!assignee) {
    return <span className="text-[10px] text-muted-foreground italic">Unassigned</span>;
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={assignee.displayName}>
      <ActorAvatar actor={assignee} size="xs" />
      <span className="max-w-[90px] truncate text-[11px] text-muted-foreground">
        {assignee.displayName}
      </span>
    </span>
  );
}

function PriorityQuickPick({ issue, orgId }: { issue: IssueRecord; orgId: string }) {
  const [open, setOpen] = useState(false);
  const priority = priorityMeta(issue.priority);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:text-foreground"
            title={`Priority: ${priority.label}`}
            data-testid={`issue-card-priority-${issue.id}`}
          />
        }
        onClick={(event) => event.stopPropagation()}
      >
        <FlagIcon className={cn('size-3.5', priority.text)} />
        <span className="sr-only">Change priority</span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-44 space-y-0.5"
        onClick={(event) => event.stopPropagation()}
      >
        {ISSUE_PRIORITY_OPTIONS.map((value) => {
          const meta = priorityMeta(value);
          return (
            <Button
              key={value}
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                'w-full justify-start gap-2 font-normal text-xs',
                issue.priority === value && 'bg-accent text-foreground',
              )}
              onClick={() => {
                setOpen(false);
                void setIssuePriority(orgId, issue.id, value);
              }}
            >
              {meta.icon}
              {meta.label}
            </Button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
