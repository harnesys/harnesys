import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { useEffect, useRef, useState } from 'react';
import { useIssueStore } from '@/entities/issue';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { issueIsClosed, parseIssueCardDragId } from '../../model/board-columns';
import { updateIssuePatch } from '../../model/issues';
import { formatTimeline, fractionalDay, instantOfDay } from '../../model/roadmap-clock';
import { buildTicks, sliceTicks } from '../../model/roadmap-ticks';
import {
  isOverdue,
  issueSpan,
  ROADMAP_LIST_DEFAULT_WIDTH,
  ROADMAP_LIST_MAX_WIDTH,
  ROADMAP_LIST_MIN_WIDTH,
  ROADMAP_WEEKEND_MIN_PX_PER_DAY,
  type RoadmapSettings,
  snapDay,
  weekendSpans,
} from '../../model/roadmap-time';
import {
  buildLanes,
  buildRowLayout,
  type RoadmapRowLayout,
  treeContextIssueIds,
} from '../../model/roadmap-tree';
import { PanelResizer } from './panel-resizer';
import { dropDates, useRoadmapDrag } from './roadmap-drag';
import { RoadmapHeader } from './roadmap-header';
import { RoadmapLinks } from './roadmap-links';
import { RoadmapEmptyState, RoadmapLaneHeader, RoadmapRow } from './roadmap-row';
import { RoadmapToolbar } from './roadmap-toolbar';
import { RoadmapUnscheduled, unscheduledIssues } from './roadmap-unscheduled';
import { useRoadmapWindow } from './use-roadmap-window';
import { useRoadmapZoom } from './use-roadmap-zoom';
import { dayAtCursorX } from './zoom-anchor';

const EMPTY_HEIGHT = 96;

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
  const now = fractionalDay(Date.now());
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set<string>());
  const [draftListWidth, setDraftListWidth] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const centeredRef = useRef<string | null>(null);
  const boardTopRef = useRef<string | null>(null);

  const listWidth = settings.listOpen ? (draftListWidth ?? settings.listWidth) : 0;
  const visible = issues.filter(
    (issue) =>
      !hiddenStatuses.includes(issue.statusKey) &&
      (settings.showFinished || !issueIsClosed(issue, statuses)),
  );
  const scheduled = visible.filter((issue) => issueSpan(issue, timeZone) !== null);
  const { range, pxPerDay, active, ready, applyPreset, ruler } = useRoadmapZoom({
    scrollRef,
    scheduled,
    now,
    timeZone,
    persistedPxPerDay: settings.pxPerDay,
    listWidth,
    onSettingsChange,
  });
  const ticks = buildTicks(range, timeZone);
  const tickWindow = useRoadmapWindow(scrollRef, range.start, range.pxPerDay, listWidth);
  const slice = sliceTicks(ticks, tickWindow.start, tickWindow.end, timeZone);
  const lanes = buildLanes(scheduled, settings.groupBy, statuses, visible, timeZone);
  const layout = buildRowLayout(lanes, settings.groupBy, collapsed);
  const treeContextIds = treeContextIssueIds(layout.rows, settings.groupBy, timeZone);
  const unscheduled = unscheduledIssues(
    issues,
    statuses,
    hiddenStatuses,
    settings.showFinished,
    timeZone,
  ).filter((issue) => !treeContextIds.has(issue.id));
  const contentHeight = scheduled.length === 0 ? EMPTY_HEIGHT : layout.height;
  const totalDays = range.end - range.start;
  const todayInRange = now >= range.start && now < range.end;
  const overdue = scheduled.filter((issue) => isOverdue(issue, statuses, now, timeZone)).length;
  const drag = useRoadmapDrag(orgId, range.pxPerDay, timeZone);
  const boardById = new Map(
    allIssues.filter((issue) => issue.boardId === boardId).map((issue) => [issue.id, issue]),
  );

  const leftAt = (index: number) => listWidth + (index - range.start) * range.pxPerDay;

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
    if (element === null || active || range.pxPerDay !== settings.pxPerDay) {
      return;
    }
    const anchor = Math.max(listWidth + 16, element.clientWidth * 0.25);
    const target = Math.max(0, leftAt(now) - anchor);
    element.scrollTo({ left: target, behavior: 'smooth' });
  };

  useEffect(() => {
    if (
      !ready ||
      active ||
      centeredRef.current === boardId ||
      range.pxPerDay !== settings.pxPerDay
    ) {
      return;
    }
    centeredRef.current = boardId;
    const element = scrollRef.current;
    if (element === null) {
      return;
    }
    const anchor = Math.max(listWidth + 16, element.clientWidth * 0.25);
    element.scrollLeft = Math.max(0, listWidth + (now - range.start) * range.pxPerDay - anchor);
    if (boardTopRef.current !== boardId) {
      boardTopRef.current = boardId;
      element.scrollTop = 0;
    }
  }, [active, boardId, ready, now, listWidth, range.start, range.pxPerDay, settings.pxPerDay]);

  const snappedDayAt = (clientX: number): number | null => {
    const element = scrollRef.current;
    if (element === null) {
      return null;
    }
    const rect = element.getBoundingClientRect();
    if (clientX < rect.left + listWidth) {
      return null;
    }
    const dayFloat = dayAtCursorX(
      clientX - rect.left,
      listWidth,
      element.scrollLeft,
      range.start,
      range.pxPerDay,
    );
    const day = snapDay(dayFloat, range.pxPerDay, timeZone);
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
      now={now}
      timeZone={timeZone}
      rangeStart={range.start}
      pxPerDay={range.pxPerDay}
      listWidth={listWidth}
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
        pxPerDay={pxPerDay}
        scheduled={scheduled.length}
        overdue={overdue}
        unscheduled={unscheduled.length}
        onSettingsChange={onSettingsChange}
        onZoomPreset={applyPreset}
        onToday={() => centerToday()}
      />
      <div className="relative flex min-h-0 flex-1">
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto overscroll-contain">
          <div
            style={{
              width: listWidth + totalDays * range.pxPerDay,
              overflowAnchor: 'none',
            }}
          >
            <RoadmapHeader
              ticks={ticks}
              slice={slice}
              pxPerDay={range.pxPerDay}
              todayInRange={todayInRange}
              listWidth={listWidth}
              ruler={ruler}
            />
            {/* biome-ignore lint/a11y/noStaticElementInteractions: pointer drag-and-drop target; dates are also editable from the issue drawer */}
            <div
              className="relative"
              style={{ height: contentHeight }}
              onDragOver={(event) => {
                const day = snappedDayAt(event.clientX);
                if (day === null) {
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropAt((previous) => (previous === day ? previous : day));
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                ) {
                  return;
                }
                setDropAt(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const issueId = parseIssueCardDragId(event.dataTransfer);
                const day = snappedDayAt(event.clientX);
                setDropAt(null);
                if (issueId === null || day === null) {
                  return;
                }
                void updateIssuePatch(orgId, issueId, dropDates(day, range.pxPerDay, timeZone));
              }}
            >
              <div className="pointer-events-none absolute inset-0">
                {range.pxPerDay >= ROADMAP_WEEKEND_MIN_PX_PER_DAY
                  ? weekendSpans(range, timeZone).map((span) => (
                      <div
                        key={`weekend-${span.start}`}
                        className="absolute inset-y-0 bg-muted/40"
                        style={{
                          left: leftAt(span.start),
                          width: (span.end - span.start) * range.pxPerDay,
                        }}
                      />
                    ))
                  : null}
                {slice.items.map((tick) => (
                  <div
                    key={`grid-${tick.index}`}
                    className="absolute inset-y-0 border-border/60 border-l"
                    style={{ left: leftAt(tick.index) }}
                  />
                ))}
                {todayInRange ? (
                  <div
                    className="absolute inset-y-0 z-0 border-destructive border-l"
                    style={{ left: leftAt(now) }}
                  />
                ) : null}
                <RoadmapLinks
                  showLinks={settings.showLinks}
                  rows={layout.rows}
                  range={range}
                  timeZone={timeZone}
                  offsetLeft={listWidth}
                  width={totalDays * range.pxPerDay}
                  height={contentHeight}
                />
              </div>
              {scheduled.length === 0 ? (
                <RoadmapEmptyState listWidth={listWidth} height={EMPTY_HEIGHT} />
              ) : null}
              {layout.lanes.map((lane) => (
                <div key={lane.key}>
                  {lane.headerTop === null ? null : (
                    <RoadmapLaneHeader
                      top={lane.headerTop}
                      label={lane.label}
                      count={lane.rows.length}
                      listWidth={listWidth}
                      onShowList={() => onSettingsChange({ listOpen: true })}
                    />
                  )}
                  {lane.rows.map(renderRow)}
                </div>
              ))}
              {dropAt === null ? null : (
                <>
                  <div
                    className="pointer-events-none absolute inset-y-0 z-20 w-px bg-primary"
                    style={{ left: leftAt(dropAt) }}
                  />
                  <div
                    className="pointer-events-none absolute top-1 z-20 rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground shadow-xs"
                    style={{ left: leftAt(dropAt) + 4 }}
                  >
                    {formatTimeline(instantOfDay(dropAt), timeZone, 'dateTime')}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        {settings.listOpen ? (
          <div className="absolute inset-y-0 z-50" style={{ left: listWidth - 3 }}>
            <PanelResizer
              width={listWidth}
              min={ROADMAP_LIST_MIN_WIDTH}
              max={ROADMAP_LIST_MAX_WIDTH}
              defaultValue={ROADMAP_LIST_DEFAULT_WIDTH}
              onChange={setDraftListWidth}
              onCommit={(width) => {
                setDraftListWidth(null);
                onSettingsChange({ listWidth: width });
              }}
              label="Resize issue list"
              testId="roadmap-list-resizer"
            />
          </div>
        ) : null}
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
