import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { useEffect, useRef, useState } from 'react';
import { useIssueStore } from '@/entities/issue';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayKey } from '@/shared/lib/format-clock';
import { issueIsClosed, parseIssueCardDragId } from '../../model/board-columns';
import { updateIssuePatch } from '../../model/issues';
import {
  buildRange,
  buildTicks,
  DAY_MS,
  dayKeyOf,
  isOverdue,
  issueSpan,
  ROADMAP_LANE_HEADER_HEIGHT,
  ROADMAP_LEFT_WIDTH,
  ROADMAP_WEEKEND_MIN_PX_PER_DAY,
  type RoadmapRange,
  type RoadmapSettings,
  todayIndex,
} from '../../model/roadmap-time';
import {
  buildLanes,
  buildRowLayout,
  type RoadmapRowLayout,
  treeContextIssueIds,
} from '../../model/roadmap-tree';
import { dropDates, useRoadmapDrag } from './roadmap-drag';
import { RoadmapHeader } from './roadmap-header';
import { RoadmapLinks } from './roadmap-links';
import { RoadmapRow } from './roadmap-row';
import { RoadmapToolbar } from './roadmap-toolbar';
import { RoadmapUnscheduled } from './roadmap-unscheduled';

const EMPTY_HEIGHT = 96;

function weekendDays(range: RoadmapRange): number[] {
  const days: number[] = [];
  for (let index = range.start; index <= range.end; index += 1) {
    const weekday = new Date(index * DAY_MS).getUTCDay();
    if (weekday === 0 || weekday === 6) {
      days.push(index);
    }
  }
  return days;
}

function unscheduledIssues(
  issues: IssueRecord[],
  statuses: BoardStatus[],
  hiddenStatuses: string[],
  showFinished: boolean,
): IssueRecord[] {
  return issues
    .filter(
      (issue) =>
        issueSpan(issue) === null &&
        issue.archivedAt === null &&
        !hiddenStatuses.includes(issue.statusKey) &&
        (showFinished || !issueIsClosed(issue, statuses)),
    )
    .sort((left, right) => left.priority - right.priority || left.title.localeCompare(right.title));
}

export function BoardRoadmap({
  boardId,
  orgId,
  issues,
  statuses,
  hiddenStatuses,
  settings,
  onSettingsChange,
}: {
  boardId: string;
  orgId: string;
  issues: IssueRecord[];
  statuses: BoardStatus[];
  hiddenStatuses: string[];
  settings: RoadmapSettings;
  onSettingsChange: (patch: Partial<RoadmapSettings>) => void;
}) {
  const timeZone = useOrgTimeZone();
  const allIssues = useIssueStore((state) => state.items);
  const today = todayIndex(timeZone);
  const [dropDay, setDropDay] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set<string>());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const centeredRef = useRef<string | null>(null);
  const boardTopRef = useRef<string | null>(null);

  const visible = issues.filter(
    (issue) =>
      !hiddenStatuses.includes(issue.statusKey) &&
      (settings.showFinished || !issueIsClosed(issue, statuses)),
  );
  const scheduled = visible.filter((issue) => issueSpan(issue) !== null);
  const range = buildRange(scheduled, today, settings.zoom);
  const ticks = buildTicks(range, settings.zoom);
  const lanes = buildLanes(scheduled, settings.groupBy, statuses, visible);
  const layout = buildRowLayout(lanes, settings.groupBy, collapsed);
  const treeContextIds = treeContextIssueIds(layout.rows, settings.groupBy);
  const unscheduled = unscheduledIssues(
    issues,
    statuses,
    hiddenStatuses,
    settings.showFinished,
  ).filter((issue) => !treeContextIds.has(issue.id));
  const contentHeight = scheduled.length === 0 ? EMPTY_HEIGHT : layout.height;
  const totalDays = range.end - range.start + 1;
  const todayInRange = today >= range.start && today <= range.end;
  const overdue = scheduled.filter((issue) => isOverdue(issue, statuses, today)).length;
  const drag = useRoadmapDrag(orgId, range.pxPerDay);
  const boardById = new Map(
    allIssues.filter((issue) => issue.boardId === boardId).map((issue) => [issue.id, issue]),
  );

  const leftAt = (index: number) => ROADMAP_LEFT_WIDTH + (index - range.start) * range.pxPerDay;

  const toggleCollapsed = (issueId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(issueId)) {
        next.delete(issueId);
      } else {
        next.add(issueId);
      }
      return next;
    });
  };

  const centerToday = () => {
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const anchor = Math.max(ROADMAP_LEFT_WIDTH + 16, element.clientWidth * 0.25);
    const target = Math.max(0, leftAt(today) - anchor);
    element.scrollTo({ left: target, behavior: 'smooth' });
  };

  useEffect(() => {
    const key = `${boardId}:${settings.zoom}`;
    if (centeredRef.current === key) {
      return;
    }
    centeredRef.current = key;
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const anchor = Math.max(ROADMAP_LEFT_WIDTH + 16, element.clientWidth * 0.25);
    element.scrollLeft = Math.max(
      0,
      ROADMAP_LEFT_WIDTH + (today - range.start) * range.pxPerDay - anchor,
    );
    if (boardTopRef.current !== boardId) {
      boardTopRef.current = boardId;
      element.scrollTop = 0;
    }
  }, [boardId, settings.zoom, today, range.start, range.pxPerDay]);

  const dayFromClientX = (clientX: number): number | null => {
    const element = scrollRef.current;
    if (element === null) {
      return null;
    }
    const rect = element.getBoundingClientRect();
    if (clientX < rect.left + ROADMAP_LEFT_WIDTH) {
      return null;
    }
    const dayFloat =
      (clientX - rect.left - ROADMAP_LEFT_WIDTH + element.scrollLeft) / range.pxPerDay;
    const day = range.start + Math.floor(dayFloat);
    return Math.min(range.end, Math.max(range.start, day));
  };

  const blockerCount = (issue: IssueRecord) =>
    (issue.dependencies ?? []).filter((dependency) => {
      if (dependency.type !== 'blocks') {
        return false;
      }
      const blocker = boardById.get(dependency.dependsOnIssueId);
      return blocker !== undefined && !issueIsClosed(blocker, statuses);
    }).length;

  const renderRow = (row: RoadmapRowLayout) => (
    <RoadmapRow
      key={row.issue.id}
      issue={row.issue}
      statuses={statuses}
      today={today}
      rangeStart={range.start}
      pxPerDay={range.pxPerDay}
      blocked={blockerCount(row.issue)}
      drag={drag}
      top={row.top}
      depth={row.depth}
      hasChildren={row.hasChildren}
      descendantCount={row.descendantCount}
      collapsed={collapsed.has(row.issue.id)}
      onToggle={toggleCollapsed}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="board-roadmap">
      <RoadmapToolbar
        settings={settings}
        scheduled={scheduled.length}
        overdue={overdue}
        unscheduled={unscheduled.length}
        onSettingsChange={onSettingsChange}
        onToday={() => centerToday()}
      />
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <div style={{ width: ROADMAP_LEFT_WIDTH + totalDays * range.pxPerDay }}>
          <RoadmapHeader ticks={ticks} pxPerDay={range.pxPerDay} todayInRange={todayInRange} />
          {/* biome-ignore lint/a11y/noStaticElementInteractions: pointer drag-and-drop target; dates are also editable from the issue drawer */}
          <div
            className="relative"
            style={{ height: contentHeight }}
            onDragOver={(event) => {
              const day = dayFromClientX(event.clientX);
              if (day === null) {
                return;
              }
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              setDropDay((previous) => (previous === day ? previous : day));
            }}
            onDragLeave={(event) => {
              if (
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              ) {
                return;
              }
              setDropDay(null);
            }}
            onDrop={(event) => {
              event.preventDefault();
              const issueId = parseIssueCardDragId(event.dataTransfer);
              const day = dayFromClientX(event.clientX);
              setDropDay(null);
              if (issueId === null || day === null) {
                return;
              }
              void updateIssuePatch(orgId, issueId, dropDates(day));
            }}
          >
            <div className="pointer-events-none absolute inset-0">
              {range.pxPerDay >= ROADMAP_WEEKEND_MIN_PX_PER_DAY
                ? weekendDays(range).map((index) => (
                    <div
                      key={`weekend-${index}`}
                      className="absolute inset-y-0 bg-muted/40"
                      style={{ left: leftAt(index), width: range.pxPerDay }}
                    />
                  ))
                : null}
              {ticks.ticks.map((tick) => (
                <div
                  key={`grid-${tick.index}`}
                  className="absolute inset-y-0 border-border/60 border-l"
                  style={{ left: leftAt(tick.index) }}
                />
              ))}
              {todayInRange ? (
                <div
                  className="absolute inset-y-0 z-0 border-destructive border-l"
                  style={{ left: leftAt(today) }}
                />
              ) : null}
              <RoadmapLinks
                showLinks={settings.showLinks}
                rows={layout.rows}
                range={range}
                width={totalDays * range.pxPerDay}
                height={contentHeight}
              />
            </div>
            {scheduled.length === 0 ? (
              <div className="flex border-b" style={{ height: EMPTY_HEIGHT }}>
                <div
                  className="sticky left-0 shrink-0 border-r bg-background"
                  style={{ width: ROADMAP_LEFT_WIDTH }}
                />
                <div className="flex-1 px-4 py-3 text-muted-foreground text-xs">
                  Nothing scheduled yet. Drag a card from Unscheduled onto the timeline or set dates
                  in the issue.
                </div>
              </div>
            ) : null}
            {layout.lanes.map((lane) => (
              <div key={lane.key}>
                {lane.headerTop === null ? null : (
                  <div
                    className="absolute inset-x-0 flex border-b bg-muted/30"
                    style={{ top: lane.headerTop, height: ROADMAP_LANE_HEADER_HEIGHT }}
                  >
                    <div
                      className="sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r bg-muted px-2 text-[10px] text-muted-foreground uppercase tracking-wide"
                      style={{ width: ROADMAP_LEFT_WIDTH }}
                    >
                      <span className="truncate font-medium">{lane.label}</span>
                      <span className="tabular-nums">{lane.rows.length}</span>
                    </div>
                  </div>
                )}
                {lane.rows.map(renderRow)}
              </div>
            ))}
            {dropDay === null ? null : (
              <>
                <div
                  className="pointer-events-none absolute inset-y-0 z-20 w-px bg-primary"
                  style={{ left: leftAt(dropDay) }}
                />
                <div
                  className="pointer-events-none absolute top-1 z-20 rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground shadow-xs"
                  style={{ left: leftAt(dropDay) + 4 }}
                >
                  {formatDayKey(dayKeyOf(dropDay))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <RoadmapUnscheduled issues={unscheduled} />
      {drag.bubble === null ? null : (
        <div
          className="pointer-events-none fixed z-50 rounded-md bg-popover px-2 py-1 text-popover-foreground text-xs shadow-md ring-1 ring-foreground/10"
          style={{ left: drag.bubble.x + 12, top: drag.bubble.y + 12 }}
        >
          {drag.bubble.label}
        </div>
      )}
    </div>
  );
}
