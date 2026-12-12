import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { CheckIcon, LockIcon, TriangleAlertIcon } from 'lucide-react';
import { formatDayKey } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { issueCode } from '../../model/board-columns';
import { useIssueDrawerStore } from '../../model/issue-drawer.store';
import { dayKeyOf, type RoadmapSpan } from '../../model/roadmap-time';
import type { RoadmapDragController } from './roadmap-drag';

const LABEL_MIN_WIDTH = 90;
const RESIZE_HANDLE_MIN_WIDTH = 24;

function spanTitle(issue: IssueRecord, span: RoadmapSpan): string {
  const start = formatDayKey(dayKeyOf(span.start));
  if (span.kind === 'milestone') {
    return `${issueCode(issue.id)} · ${start}`;
  }
  return `${issueCode(issue.id)} · ${start} – ${formatDayKey(dayKeyOf(span.end))}`;
}

export function RoadmapBar({
  issue,
  span,
  status,
  rangeStart,
  pxPerDay,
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
    const center = (span.start - rangeStart) * pxPerDay + pxPerDay / 2;
    return (
      <button
        type="button"
        data-testid={`roadmap-bar-${issue.id}`}
        className={cn(
          'group/bar absolute top-1/2 z-[1] flex size-[18px] -translate-y-1/2 items-center justify-center',
          closed && 'opacity-60',
        )}
        style={{ left: center - 9, touchAction: 'none' }}
        title={spanTitle(issue, span)}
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
  const left = (span.start - rangeStart) * pxPerDay;
  const width = Math.max((span.end - span.start + 1) * pxPerDay, 6);
  return (
    <button
      type="button"
      data-testid={`roadmap-bar-${issue.id}`}
      className={cn(
        'group/bar absolute top-1/2 z-[1] flex h-6 -translate-y-1/2 items-center gap-1 overflow-hidden rounded-md border px-1 text-left text-[10px] shadow-xs transition-opacity',
        closed && 'opacity-60',
      )}
      style={{
        left,
        width,
        backgroundColor: `${color}26`,
        borderColor: `${color}80`,
        color,
        touchAction: 'none',
      }}
      title={spanTitle(issue, span)}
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
      {width < RESIZE_HANDLE_MIN_WIDTH ? null : (
        <>
          <span
            className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-black/20 opacity-0 transition-opacity group-hover/bar:opacity-100"
            style={{ touchAction: 'none' }}
            aria-hidden
            onPointerDown={(event) => {
              event.stopPropagation();
              drag.handlePointerDown(event, issue, 'start');
            }}
            onPointerMove={drag.handlePointerMove}
            onPointerUp={drag.handlePointerUp}
            onPointerCancel={drag.handlePointerCancel}
          />
          <span
            className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-black/20 opacity-0 transition-opacity group-hover/bar:opacity-100"
            style={{ touchAction: 'none' }}
            aria-hidden
            onPointerDown={(event) => {
              event.stopPropagation();
              drag.handlePointerDown(event, issue, 'end');
            }}
            onPointerMove={drag.handlePointerMove}
            onPointerUp={drag.handlePointerUp}
            onPointerCancel={drag.handlePointerCancel}
          />
        </>
      )}
    </button>
  );
}
