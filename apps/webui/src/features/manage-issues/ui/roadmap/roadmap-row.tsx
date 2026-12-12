import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { ChevronRightIcon, PanelLeftOpenIcon } from 'lucide-react';
import { ActorAvatar } from '@/entities/actor';
import { isDateOnlyValue } from '@/shared/lib/time-zone';
import { cn } from '@/shared/lib/utils';
import { issueCode, issueIsClosed, statusOf } from '../../model/board-columns';
import { useIssueDrawerStore } from '../../model/issue-drawer.store';
import { issueTypeIcon } from '../../model/issue-meta';
import {
  formatTimeline,
  instantOfDay,
  parseInstant,
  type TimelineLabelStyle,
} from '../../model/roadmap-clock';
import {
  isOverdue,
  issueSpan,
  overdueLabel,
  ROADMAP_LANE_HEADER_HEIGHT,
  ROADMAP_ROW_HEIGHT,
  type RoadmapSpan,
  tickKindFor,
} from '../../model/roadmap-time';
import { RoadmapBar } from './roadmap-bar';
import type { RoadmapDragController } from './roadmap-drag';

function detailStyle(pxPerDay: number, value: string | null): TimelineLabelStyle {
  const kind = tickKindFor(pxPerDay);
  if (kind !== 'hour' && kind !== 'minute') {
    return 'date';
  }
  return value !== null && !isDateOnlyValue(value) ? 'dateTime' : 'date';
}

export function RoadmapEmptyState({ listWidth, height }: { listWidth: number; height: number }) {
  return (
    <div className="flex border-b" style={{ height }}>
      {listWidth > 0 ? (
        <div
          className="sticky left-0 shrink-0 border-r bg-background"
          style={{ width: listWidth }}
        />
      ) : null}
      <div className="flex-1 px-4 py-3 text-muted-foreground text-xs">
        Nothing scheduled yet. Drag a card from Unscheduled onto the timeline or set dates in the
        issue.
      </div>
    </div>
  );
}

export function RoadmapLaneHeader({
  top,
  label,
  count,
  listWidth,
  onShowList,
}: {
  top: number;
  label: string;
  count: number;
  listWidth: number;
  onShowList: () => void;
}) {
  return (
    <div
      className="absolute inset-x-0 flex border-b bg-muted/30"
      style={{ top, height: ROADMAP_LANE_HEADER_HEIGHT }}
    >
      {listWidth > 0 ? (
        <div
          className="sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r bg-muted px-2 text-[10px] text-muted-foreground uppercase tracking-wide"
          style={{ width: listWidth }}
        >
          <span className="truncate font-medium">{label}</span>
          <span className="tabular-nums">{count}</span>
        </div>
      ) : (
        <button
          type="button"
          className="sticky left-0 z-10 flex h-full shrink-0 items-center gap-1.5 bg-muted px-2 text-[10px] text-muted-foreground uppercase tracking-wide outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Show issue list"
          title="Show issue list"
          data-testid="roadmap-list-open"
          onClick={onShowList}
        >
          <PanelLeftOpenIcon className="size-3" />
          <span className="truncate font-medium">{label}</span>
          <span className="tabular-nums">{count}</span>
        </button>
      )}
    </div>
  );
}

export function RoadmapRow({
  issue,
  statuses,
  now,
  timeZone,
  rangeStart,
  pxPerDay,
  listWidth,
  blocked,
  drag,
  top,
  depth,
  hasChildren,
  descendantCount,
  collapsed,
  onToggle,
}: {
  issue: IssueRecord;
  statuses: BoardStatus[];
  now: number;
  timeZone: string;
  rangeStart: number;
  pxPerDay: number;
  listWidth: number;
  blocked: number;
  drag: RoadmapDragController;
  top: number;
  depth: number;
  hasChildren: boolean;
  descendantCount: number;
  collapsed: boolean;
  onToggle: (issueId: string) => void;
}) {
  const status = statusOf(statuses, issue.statusKey);
  const closed = issueIsClosed(issue, statuses);
  const overdue = isOverdue(issue, statuses, now, timeZone);
  const start = parseInstant(issue.startDate, 'start', timeZone);
  const due = parseInstant(issue.dueDate, 'due', timeZone);
  const span = issueSpan(issue, timeZone);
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
  if (start !== null && due !== null) {
    const startLabel = formatTimeline(start, timeZone, detailStyle(pxPerDay, issue.startDate));
    const dueLabel = formatTimeline(due, timeZone, detailStyle(pxPerDay, issue.dueDate));
    dueText = (
      <span
        className={cn('max-w-32 truncate text-[10px]', overdue && 'text-destructive')}
        title={`${startLabel} → ${dueLabel}`}
      >
        {startLabel} → {dueLabel}
      </span>
    );
  } else if (due !== null) {
    dueText = overdue ? (
      <span className="text-[10px] text-destructive">{overdueLabel(instantOfDay(now) - due)}</span>
    ) : (
      <span className="text-[10px] text-muted-foreground">
        {formatTimeline(due, timeZone, detailStyle(pxPerDay, issue.dueDate))}
      </span>
    );
  } else if (start !== null) {
    dueText = (
      <span className="text-[10px] text-muted-foreground">
        {formatTimeline(start, timeZone, detailStyle(pxPerDay, issue.startDate))}
      </span>
    );
  }
  let leadingSlot: React.ReactNode = null;
  if (hasChildren) {
    leadingSlot = (
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          className="pointer-events-auto flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label={collapsed ? 'Expand nested issues' : 'Collapse nested issues'}
          title={
            collapsed
              ? `Show ${descendantCount} nested issues`
              : `Hide ${descendantCount} nested issues`
          }
          onClick={(event) => {
            event.stopPropagation();
            onToggle(issue.id);
          }}
        >
          <ChevronRightIcon
            className={cn('size-3 transition-transform', !collapsed && 'rotate-90')}
          />
        </button>
        <span
          className="pointer-events-none text-[9px] text-muted-foreground tabular-nums"
          aria-hidden
        >
          {descendantCount}
        </span>
      </span>
    );
  } else if (depth > 0) {
    leadingSlot = <span className="size-4 shrink-0" aria-hidden />;
  }
  return (
    <div
      className="group/row absolute inset-x-0 flex border-b"
      style={{ top, height: ROADMAP_ROW_HEIGHT }}
    >
      {listWidth > 0 ? (
        <div
          className="sticky left-0 z-10 flex shrink-0 items-center border-r bg-background pr-2"
          style={{ width: listWidth, paddingLeft: 12 + depth * 14 }}
          data-testid={`roadmap-row-${issue.id}`}
        >
          <span
            className="pointer-events-none absolute inset-0 z-0 bg-accent/0 transition-colors group-hover/row:bg-accent/15"
            aria-hidden
          />
          <button
            type="button"
            className="absolute inset-0 z-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            aria-label={`Open ${issueCode(issue.id)}`}
            onClick={open}
          />
          <span className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-2">
            {leadingSlot}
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
          </span>
        </div>
      ) : null}
      <div className={cn('relative flex-1 overflow-hidden', closed && 'bg-muted/20')}>
        <span
          className="pointer-events-none absolute inset-0 z-0 bg-accent/0 transition-colors group-hover/row:bg-accent/5"
          aria-hidden
        />
        <button
          type="button"
          className="absolute inset-0 cursor-pointer"
          tabIndex={-1}
          aria-hidden
          onClick={open}
        />
        {renderedSpan === null ? null : (
          <RoadmapBar
            issue={issue}
            span={renderedSpan}
            status={status}
            rangeStart={rangeStart}
            pxPerDay={pxPerDay}
            timeZone={timeZone}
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
