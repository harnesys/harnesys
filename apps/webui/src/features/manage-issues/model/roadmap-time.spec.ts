import { describe, expect, test } from 'bun:test';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { anchorScrollLeft, dayAtCursorX } from '../ui/roadmap/zoom-anchor.ts';
import { fractionalDay, instantOfDay, localParts, parseInstant } from './roadmap-clock.ts';
import {
  buildRange,
  clampDue,
  clampPxPerDay,
  clampRoadmapListWidth,
  clampStart,
  DEFAULT_ROADMAP_SETTINGS,
  isOverdue,
  issueSpan,
  ROADMAP_LIST_DEFAULT_WIDTH,
  ROADMAP_LIST_MAX_WIDTH,
  ROADMAP_LIST_MIN_WIDTH,
  ROADMAP_MAX_PX_PER_DAY,
  ROADMAP_ZOOM_PRESETS,
  type RoadmapRange,
  type RoadmapTickKind,
  snapDay,
  snapStepMs,
  tickKindFor,
  weekendSpans,
} from './roadmap-time.ts';

const MOSCOW = 'Europe/Moscow';
const NEW_YORK = 'America/New_York';

const STATUSES: BoardStatus[] = [
  { key: 'todo', label: 'Todo', category: 'backlog', order: 1, isEntry: true },
  { key: 'doing', label: 'Doing', category: 'started', order: 2, isEntry: false },
  { key: 'done', label: 'Done', category: 'finished', order: 3, isEntry: false },
];

function issue(overrides: Partial<IssueRecord>): IssueRecord {
  return {
    id: 'issue-1',
    boardId: 'board-1',
    title: 'Issue',
    description: '',
    statusKey: 'todo',
    priority: 3,
    type: 'task',
    assignee: null,
    assigneeActorId: null,
    assigneeKind: 'none',
    assignedBy: null,
    assignedAt: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function rangeOf(
  startIso: string,
  endIso: string,
  pxPerDay: number,
  tickKind: RoadmapTickKind,
): RoadmapRange {
  return {
    start: fractionalDay(Date.parse(startIso)),
    end: fractionalDay(Date.parse(endIso)),
    pxPerDay,
    tickKind,
  };
}

describe('roadmap time', () => {
  test('legacy date-only values parse to local start and due edges', () => {
    expect(parseInstant('2026-03-03', 'start', MOSCOW)).toBe(
      Date.parse('2026-03-02T21:00:00.000Z'),
    );
    expect(parseInstant('2026-03-03', 'due', MOSCOW)).toBe(Date.parse('2026-03-03T20:59:59.999Z'));
    expect(issueSpan(issue({ startDate: '2026-03-03', dueDate: '2026-03-05' }), MOSCOW)).toEqual({
      start: fractionalDay(Date.parse('2026-03-02T21:00:00.000Z')),
      end: fractionalDay(Date.parse('2026-03-05T20:59:59.999Z')),
      kind: 'bar',
    });
  });

  test('ISO instants keep minute precision in any organization timezone', () => {
    const span = issueSpan(
      issue({ startDate: '2026-03-03T10:15:00.000Z', dueDate: '2026-03-03T12:45:00.000Z' }),
      MOSCOW,
    );
    expect(span?.kind).toBe('bar');
    expect(new Date(instantOfDay(span?.start ?? Number.NaN)).toISOString()).toBe(
      '2026-03-03T10:15:00.000Z',
    );
    expect(new Date(instantOfDay(span?.end ?? Number.NaN)).toISOString()).toBe(
      '2026-03-03T12:45:00.000Z',
    );
  });

  test('spans classify bar, milestone and none, normalizing order', () => {
    expect(issueSpan(issue({ startDate: '2026-03-03', dueDate: '2026-03-01' }), 'UTC')).toEqual({
      start: fractionalDay(Date.parse('2026-03-01T23:59:59.999Z')),
      end: fractionalDay(Date.parse('2026-03-03T00:00:00.000Z')),
      kind: 'bar',
    });
    expect(issueSpan(issue({ dueDate: '2026-03-05' }), 'UTC')).toEqual({
      start: fractionalDay(Date.parse('2026-03-05T23:59:59.999Z')),
      end: fractionalDay(Date.parse('2026-03-05T23:59:59.999Z')),
      kind: 'milestone',
    });
    expect(issueSpan(issue({}), 'UTC')).toBeNull();
  });

  test('overdue compares the due instant with the current instant', () => {
    const now = fractionalDay(Date.parse('2026-03-10T09:00:00.000Z'));
    expect(isOverdue(issue({ dueDate: '2026-03-10T08:59:00.000Z' }), STATUSES, now, 'UTC')).toBe(
      true,
    );
    expect(isOverdue(issue({ dueDate: '2026-03-10T09:00:00.000Z' }), STATUSES, now, 'UTC')).toBe(
      false,
    );
    expect(isOverdue(issue({ dueDate: '2026-03-10' }), STATUSES, now, 'UTC')).toBe(false);
    expect(
      isOverdue(
        issue({ dueDate: '2026-03-10T08:59:00.000Z', statusKey: 'done' }),
        STATUSES,
        now,
        'UTC',
      ),
    ).toBe(false);
  });

  test('range covers every span and now, padded and snapped to local boundaries', () => {
    const now = fractionalDay(Date.parse('2026-03-10T09:00:00.000Z'));
    const range = buildRange(
      [issue({ startDate: '2026-03-01', dueDate: '2026-03-30' })],
      now,
      8,
      0,
      MOSCOW,
    );
    expect(range.tickKind).toBe('week');
    expect(range.pxPerDay).toBe(8);
    expect(range.start).toBeLessThanOrEqual(now - 14);
    expect(range.end).toBeGreaterThanOrEqual(now + 14);
    expect(range.end).toBeGreaterThan(fractionalDay(Date.parse('2026-03-30T20:59:59.999Z')));
    expect(localParts(MOSCOW, instantOfDay(range.start))?.weekday).toBe(1);
    expect(localParts(MOSCOW, instantOfDay(range.start))?.hours).toBe(0);
    expect(localParts(MOSCOW, instantOfDay(range.end))?.weekday).toBe(1);
  });

  test('range pads at least one viewport on both sides', () => {
    const now = fractionalDay(Date.parse('2026-03-10T09:00:00.000Z'));
    const pxPerDay = 8;
    const viewportPx = 1600;
    const viewportDays = viewportPx / pxPerDay;
    const range = buildRange([], now, pxPerDay, viewportPx, 'UTC');
    expect(range.start).toBeLessThanOrEqual(now - viewportDays);
    expect(range.end).toBeGreaterThanOrEqual(now + viewportDays);
  });

  test('px per day clamps to the supported range', () => {
    expect(clampPxPerDay(0)).toBe(0.35);
    expect(clampPxPerDay(100_000)).toBe(ROADMAP_MAX_PX_PER_DAY);
    expect(ROADMAP_MAX_PX_PER_DAY).toBe(43_200);
    expect(clampPxPerDay(8)).toBe(8);
  });

  test('issue list width clamps and defaults stay usable', () => {
    expect(clampRoadmapListWidth(100)).toBe(ROADMAP_LIST_MIN_WIDTH);
    expect(clampRoadmapListWidth(999)).toBe(ROADMAP_LIST_MAX_WIDTH);
    expect(DEFAULT_ROADMAP_SETTINGS.listWidth).toBe(ROADMAP_LIST_DEFAULT_WIDTH);
    expect(DEFAULT_ROADMAP_SETTINGS.listOpen).toBe(true);
  });

  test('zoom presets and tick kinds share the same thresholds', () => {
    for (const preset of ROADMAP_ZOOM_PRESETS) {
      expect(tickKindFor(preset.pxPerDay)).toBe(preset.id);
    }
    expect(tickKindFor(2880)).toBe('minute');
    expect(tickKindFor(2159.99)).toBe('hour');
    expect(tickKindFor(180)).toBe('hour');
    expect(tickKindFor(179.99)).toBe('day');
    expect(tickKindFor(18)).toBe('day');
    expect(tickKindFor(17.99)).toBe('week');
    expect(tickKindFor(4.6)).toBe('week');
    expect(tickKindFor(4.59)).toBe('month');
    expect(tickKindFor(1.6)).toBe('month');
    expect(tickKindFor(1.59)).toBe('quarter');
    expect(tickKindFor(0.35)).toBe('quarter');
  });

  test('drag snapping tightens as the zoom level deepens', () => {
    expect(snapStepMs(2880)).toBe(900_000);
    expect(snapStepMs(2160)).toBe(900_000);
    expect(snapStepMs(4319)).toBe(900_000);
    expect(snapStepMs(4320)).toBe(300_000);
    expect(snapStepMs(21_599)).toBe(300_000);
    expect(snapStepMs(21_600)).toBe(60_000);
    expect(snapStepMs(43_200)).toBe(60_000);
    expect(snapStepMs(720)).toBe(300_000);
    expect(snapStepMs(28)).toBe(900_000);
    expect(snapStepMs(8)).toBe(86_400_000);
    expect(snapStepMs(2.6)).toBe(86_400_000);
    expect(snapStepMs(0.9)).toBe(86_400_000);
    expect(
      instantOfDay(snapDay(fractionalDay(Date.parse('2026-03-07T06:00:00-05:00')), 2.6, NEW_YORK)),
    ).toBe(Date.parse('2026-03-07T05:00:00.000Z'));
  });

  test('weekend shading follows local days across the spring-forward change', () => {
    const range = rangeOf('2026-03-07T05:00:00.000Z', '2026-03-10T04:00:00.000Z', 28, 'day');
    const spans = weekendSpans(range, NEW_YORK);
    expect(spans).toHaveLength(2);
    expect(instantOfDay(spans[0]?.start ?? Number.NaN)).toBe(
      Date.parse('2026-03-07T05:00:00.000Z'),
    );
    expect(instantOfDay(spans[1]?.end ?? Number.NaN)).toBe(Date.parse('2026-03-09T04:00:00.000Z'));
  });

  test('anchor keeps the day under the cursor for any scale change', () => {
    const listWidth = 280;
    const cursorX = 450;
    const scrollLeft = 200;
    const rangeStart = 1000;
    const pxPerDay = 8;
    const anchorDay = dayAtCursorX(cursorX, listWidth, scrollLeft, rangeStart, pxPerDay);

    const zoomInPx = 16;
    const zoomInStart = 990;
    const zoomInScroll = anchorScrollLeft({
      anchorDay,
      cursorX,
      listWidth,
      rangeStart: zoomInStart,
      pxPerDay: zoomInPx,
    });
    expect(dayAtCursorX(cursorX, listWidth, zoomInScroll, zoomInStart, zoomInPx)).toBeCloseTo(
      anchorDay,
      10,
    );
    expect(listWidth + (anchorDay - zoomInStart) * zoomInPx - zoomInScroll).toBeCloseTo(
      cursorX,
      10,
    );

    const zoomOutPx = 2.6;
    const zoomOutStart = 600;
    const zoomOutScroll = anchorScrollLeft({
      anchorDay,
      cursorX,
      listWidth,
      rangeStart: zoomOutStart,
      pxPerDay: zoomOutPx,
    });
    expect(dayAtCursorX(cursorX, listWidth, zoomOutScroll, zoomOutStart, zoomOutPx)).toBeCloseTo(
      anchorDay,
      10,
    );
    expect(listWidth + (anchorDay - zoomOutStart) * zoomOutPx - zoomOutScroll).toBeCloseTo(
      cursorX,
      10,
    );

    const extremePx = 43_200;
    const extremeScroll = anchorScrollLeft({
      anchorDay,
      cursorX,
      listWidth,
      rangeStart,
      pxPerDay: extremePx,
    });
    expect(dayAtCursorX(cursorX, listWidth, extremeScroll, rangeStart, extremePx)).toBeCloseTo(
      anchorDay,
      10,
    );
  });

  test('anchor scroll clamps only at the scroll edges', () => {
    const base = { anchorDay: 1000, cursorX: 300, listWidth: 280, rangeStart: 900, pxPerDay: 8 };
    expect(anchorScrollLeft(base)).toBe(780);
    expect(anchorScrollLeft({ ...base, anchorDay: 800 })).toBe(0);
    expect(anchorScrollLeft({ ...base, maxScroll: 500 })).toBe(500);
  });

  test('resize clamps keep start before due', () => {
    expect(clampStart(10, 5)).toBe(5);
    expect(clampStart(4, 5)).toBe(4);
    expect(clampDue(10, 5)).toBe(10);
    expect(clampDue(10, 12)).toBe(12);
  });
});
