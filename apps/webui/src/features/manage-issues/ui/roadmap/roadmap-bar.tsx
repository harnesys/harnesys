import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { CheckIcon, LockIcon, TriangleAlertIcon } from 'lucide-react';
import { isDateOnlyValue } from '@/shared/lib/time-zone';
import { cn } from '@/shared/lib/utils';
import { issueCode } from '../../model/board-columns';
import { useIssueDrawerStore } from '../../model/issue-drawer.store';
import { formatTimeline, instantOfDay, type TimelineLabelStyle } from '../../model/roadmap-clock';
import {
  barLeft,
  barWidth,
  ROADMAP_MILESTONE_SIZE,
  type RoadmapSpan,
} from '../../model/roadmap-time';
import type { RoadmapDragController } from './roadmap-drag';

const LABEL_MIN_WIDTH = 90;
const MIN_RESIZE_WIDTH = 16;

function edgeStyle(raw: string | null): TimelineLabelStyle {
  return raw !== null && isDateOnlyValue(raw) ? 'date' : 'dateTime';
}

function spanTitle(issue: IssueRecord, span: RoadmapSpan, timeZone: string): string {
  const start = formatTimeline(
    instantOfDay(span.start),
    timeZone,
    edgeStyle(issue.startDate ?? issue.dueDate),
  );
  if (span.kind === 'milestone') {
    return `${issueCode(issue.id)} · ${start}`;
  }
  const end = formatTimeline(
    instantOfDay(span.end),
    timeZone,
    edgeStyle(issue.dueDate ?? issue.startDate),
  );
  return `${issueCode(issue.id)} · ${start} – ${end}`;
}

export function RoadmapBar({
  issue,
  span,
  status,
  rangeStart,
  pxPerDay,
  timeZone,
  closed,
  overdue,
  blocked,
  drag,
}: {
  issue: IssueRecord;
  span: RoadmapSpan;
  status: BoardStatus | undefined;
  rangeStart: number;
  pxPerDay: number;
  timeZone: string;
  closed: boolean;
  overdue: boolean;
  blocked: number;
  drag: RoadmapDragController;
}) {
  const color = status?.color ?? '#94a3b8';
  const open = () => {
    if (!drag.suppressClick()) {
      useIssueDrawerStore.getState().openIssue(issue.id);
    }
  };
  if (span.kind === 'milestone') {
    return (
      <button
        type="button"
        data-testid={`roadmap-bar-${issue.id}`}
        className={cn(
          'group/bar absolute top-1/2 z-[2] flex -translate-y-1/2 cursor-grab items-center justify-center active:cursor-grabbing',
          closed && 'opacity-60',
        )}
        style={{
          left: barLeft(span, rangeStart, pxPerDay),
          width: ROADMAP_MILESTONE_SIZE,
          height: ROADMAP_MILESTONE_SIZE,
          touchAction: 'none',
        }}
        title={spanTitle(issue, span, timeZone)}
        aria-label={issue.title}
        onPointerDown={(event) => drag.handlePointerDown(event, issue, 'move')}
        onPointerMove={drag.handlePointerMove}
        onPointerUp={drag.handlePointerUp}
        onPointerCancel={drag.handlePointerCancel}
        onClick={open}
      >
        <span
          className="size-2.5 rotate-45 rounded-[2px] shadow-xs"
          style={{ backgroundColor: color }}
          aria-hidden
        />
        {overdue ? (
          <TriangleAlertIcon className="absolute -top-1.5 -right-1.5 size-3 text-destructive" />
        ) : null}
      </button>
    );
  }
  const width = barWidth(span, pxPerDay);
  const handleWidth = Math.min(8, Math.max(4, width * 0.2));
  return (
    <button
      type="button"
      data-testid={`roadmap-bar-${issue.id}`}
      className={cn(
        'group/bar absolute top-1/2 z-[2] flex h-6 -translate-y-1/2 cursor-grab items-center gap-1 overflow-hidden rounded-md border px-1 text-left text-[10px] shadow-xs transition-opacity active:cursor-grabbing',
        closed && 'opacity-60',
      )}
      style={{
        left: barLeft(span, rangeStart, pxPerDay),
        width,
        backgroundColor: `${color}26`,
        borderColor: `${color}80`,
        color,
        touchAction: 'none',
      }}
      title={`Drag to reschedule · drag an edge to change the length · ${spanTitle(issue, span, timeZone)}`}
      aria-label={issue.title}
      onPointerDown={(event) => drag.handlePointerDown(event, issue, 'move')}
      onPointerMove={drag.handlePointerMove}
      onPointerUp={drag.handlePointerUp}
      onPointerCancel={drag.handlePointerCancel}
      onClick={open}
    >
      {overdue ? (
        <span className="absolute inset-y-0 left-0 w-0.5 bg-destructive" aria-hidden />
      ) : null}
      {closed ? <CheckIcon className="size-3 shrink-0" /> : null}
      {overdue ? <TriangleAlertIcon className="size-3 shrink-0" /> : null}
      {blocked > 0 ? <LockIcon className="size-3 shrink-0" /> : null}
      {width >= LABEL_MIN_WIDTH ? (
        <span className="min-w-0 truncate font-medium">
          {issueCode(issue.id)} · {issue.title}
        </span>
      ) : null}
      {width < MIN_RESIZE_WIDTH ? null : (
        <>
          <span
            className="absolute inset-y-0 left-0 z-[3] flex cursor-ew-resize items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover/bar:opacity-100"
            style={{ width: handleWidth, touchAction: 'none' }}
            aria-hidden
            onPointerDown={(event) => {
              event.stopPropagation();
              drag.handlePointerDown(event, issue, 'start');
            }}
            onPointerMove={drag.handlePointerMove}
            onPointerUp={drag.handlePointerUp}
            onPointerCancel={drag.handlePointerCancel}
          >
            <span className="h-2.5 w-px rounded bg-black/60" />
          </span>
          <span
            className="absolute inset-y-0 right-0 z-[3] flex cursor-ew-resize items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover/bar:opacity-100"
            style={{ width: handleWidth, touchAction: 'none' }}
            aria-hidden
            onPointerDown={(event) => {
              event.stopPropagation();
              drag.handlePointerDown(event, issue, 'end');
            }}
            onPointerMove={drag.handlePointerMove}
            onPointerUp={drag.handlePointerUp}
            onPointerCancel={drag.handlePointerCancel}
          >
            <span className="h-2.5 w-px rounded bg-black/60" />
          </span>
        </>
      )}
    </button>
  );
}
