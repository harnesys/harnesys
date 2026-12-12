import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { ActorAvatar } from '@/entities/actor';
import { formatDayKey } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { issueCode, issueIsClosed, statusOf } from '../../model/board-columns';
import { useIssueDrawerStore } from '../../model/issue-drawer.store';
import { issueTypeIcon } from '../../model/issue-meta';
import {
  dayIndex,
  dayKeyOf,
  isOverdue,
  issueSpan,
  ROADMAP_LEFT_WIDTH,
  ROADMAP_ROW_HEIGHT,
  type RoadmapSpan,
} from '../../model/roadmap-time';
import { RoadmapBar } from './roadmap-bar';
import type { RoadmapDragController } from './roadmap-drag';

export function RoadmapRow({
  issue,
  statuses,
  today,
  rangeStart,
  pxPerDay,
  blocked,
  drag,
}: {
  issue: IssueRecord;
  statuses: BoardStatus[];
  today: number;
  rangeStart: number;
  pxPerDay: number;
  blocked: number;
  drag: RoadmapDragController;
}) {
  const status = statusOf(statuses, issue.statusKey);
  const closed = issueIsClosed(issue, statuses);
  const overdue = isOverdue(issue, statuses, today);
  const due = dayIndex(issue.dueDate);
  const span = issueSpan(issue);
  const preview = drag.preview;
  const renderedSpan: RoadmapSpan | null =
    span !== null && preview !== null && preview.issueId === issue.id
      ? { start: preview.start, end: preview.end, kind: span.kind }
      : span;
  const open = () => {
    if (!drag.suppressClick()) {
      useIssueDrawerStore.getState().openIssue(issue.id);
    }
  };
  let dueText: React.ReactNode = null;
  if (due !== null) {
    dueText = overdue ? (
      <span className="text-[10px] text-destructive">{today - due}d overdue</span>
    ) : (
      <span className="text-[10px] text-muted-foreground">{formatDayKey(dayKeyOf(due))}</span>
    );
  }
  return (
    <div className="relative flex border-b" style={{ height: ROADMAP_ROW_HEIGHT }}>
      <button
        type="button"
        className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r bg-background px-2 text-left transition-colors hover:bg-accent/30"
        style={{ width: ROADMAP_LEFT_WIDTH }}
        data-testid={`roadmap-row-${issue.id}`}
        onClick={open}
      >
        <span className="shrink-0 text-muted-foreground">{issueTypeIcon(issue.type)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1">
            <span className="shrink-0 font-mono text-[9px] text-muted-foreground uppercase">
              {issueCode(issue.id)}
            </span>
            <span className="flex min-w-0 items-center gap-1 text-[10px] text-muted-foreground">
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: status?.color ?? '#94a3b8' }}
              />
              <span className="truncate">{status?.label ?? issue.statusKey}</span>
            </span>
            {blocked > 0 ? (
              <span className="shrink-0 rounded bg-destructive/10 px-1 py-0.5 text-[9px] text-destructive">
                {blocked} blocked
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 block truncate font-medium text-xs">{issue.title}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          {issue.assignee ? (
            <span className="flex items-center gap-1">
              <ActorAvatar actor={issue.assignee} size="xs" />
              <span className="max-w-16 truncate text-[10px] text-muted-foreground">
                {issue.assignee.displayName}
              </span>
            </span>
          ) : (
            <span className="text-[10px] text-muted-foreground italic">Unassigned</span>
          )}
          {dueText}
        </span>
      </button>
      <div className={cn('relative flex-1 overflow-hidden', closed && 'bg-muted/20')}>
        <button
          type="button"
          className="absolute inset-0 cursor-pointer"
          tabIndex={-1}
          aria-label={`Open ${issueCode(issue.id)}`}
          onClick={open}
        />
        {renderedSpan === null ? null : (
          <RoadmapBar
            issue={issue}
            span={renderedSpan}
            status={status}
            rangeStart={rangeStart}
            pxPerDay={pxPerDay}
            closed={closed}
            overdue={overdue}
            blocked={blocked}
            drag={drag}
          />
        )}
      </div>
    </div>
  );
}
