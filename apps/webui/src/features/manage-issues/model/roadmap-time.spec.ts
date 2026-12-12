import { describe, expect, test } from 'bun:test';
import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { anchorScrollLeft, dayAtCursorX } from '../ui/roadmap/zoom-anchor.ts';
import {
  buildRange,
  buildTicks,
  clampDue,
  clampPxPerDay,
  clampRoadmapListWidth,
  clampStart,
  DEFAULT_ROADMAP_SETTINGS,
  dayIndex,
  dayKeyOf,
  deriveZoomPreset,
  isOverdue,
  issueSpan,
  ROADMAP_LIST_DEFAULT_WIDTH,
  ROADMAP_LIST_MAX_WIDTH,
  ROADMAP_LIST_MIN_WIDTH,
  ROADMAP_ZOOM_PRESETS,
  tickKindFor,
} from './roadmap-time.ts';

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

function requiredDayIndex(value: string): number {
  const index = dayIndex(value);
  if (index === null) {
    throw new Error(`Expected a valid day index for ${value}`);
  }
  return index;
}

describe('roadmap time', () => {
  test('day indices roundtrip for date-only and ISO values', () => {
    const index = requiredDayIndex('2026-03-03');
    expect(dayKeyOf(index)).toBe('2026-03-03');
    expect(dayIndex('2026-03-03T23:30:00.000Z')).toBe(index);
    expect(dayIndex('not-a-date')).toBeNull();
    expect(dayIndex(null)).toBeNull();
  });

  test('spans classify bar, milestone and none', () => {
    expect(issueSpan(issue({ startDate: '2026-03-03', dueDate: '2026-03-01' }))).toEqual({
      start: requiredDayIndex('2026-03-01'),
      end: requiredDayIndex('2026-03-03'),
      kind: 'bar',
    });
    expect(issueSpan(issue({ dueDate: '2026-03-05' }))).toEqual({
      start: requiredDayIndex('2026-03-05'),
      end: requiredDayIndex('2026-03-05'),
      kind: 'milestone',
    });
    expect(issueSpan(issue({}))).toBeNull();
  });

  test('overdue is strict before today and ignores closed issues', () => {
    const today = requiredDayIndex('2026-03-10');
    expect(isOverdue(issue({ dueDate: '2026-03-09' }), STATUSES, today)).toBe(true);
    expect(isOverdue(issue({ dueDate: '2026-03-10' }), STATUSES, today)).toBe(false);
    expect(isOverdue(issue({ dueDate: '2026-03-09', statusKey: 'done' }), STATUSES, today)).toBe(
      false,
    );
  });

  test('range covers today and every span with padding and Monday snapping', () => {
    const today = requiredDayIndex('2026-03-10');
    const range = buildRange([issue({ startDate: '2026-03-01', dueDate: '2026-03-30' })], today, 8);
    expect(range.pxPerDay).toBe(8);
    expect(range.tickKind).toBe('week');
    expect(range.start).toBeLessThanOrEqual(requiredDayIndex('2026-02-15'));
    expect(range.end).toBeGreaterThanOrEqual(requiredDayIndex('2026-04-13'));
    expect(range.start).toBeLessThanOrEqual(today);
    expect(range.end).toBeGreaterThanOrEqual(today);
    expect(new Date(range.start * 86_400_000).getUTCDay()).toBe(1);
  });

  test('px per day clamps to the supported range', () => {
    expect(clampPxPerDay(0)).toBe(0.35);
    expect(clampPxPerDay(1000)).toBe(48);
    expect(clampPxPerDay(8)).toBe(8);
  });

  test('issue list width clamps and defaults stay usable', () => {
    expect(clampRoadmapListWidth(100)).toBe(ROADMAP_LIST_MIN_WIDTH);
    expect(clampRoadmapListWidth(999)).toBe(ROADMAP_LIST_MAX_WIDTH);
    expect(DEFAULT_ROADMAP_SETTINGS.listWidth).toBe(ROADMAP_LIST_DEFAULT_WIDTH);
    expect(DEFAULT_ROADMAP_SETTINGS.listOpen).toBe(true);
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
  });

  test('anchor scroll clamps only at the scroll edges', () => {
    const base = { anchorDay: 1000, cursorX: 300, listWidth: 280, rangeStart: 900, pxPerDay: 8 };
    expect(anchorScrollLeft(base)).toBe(780);
    expect(anchorScrollLeft({ ...base, anchorDay: 800 })).toBe(0);
    expect(anchorScrollLeft({ ...base, maxScroll: 500 })).toBe(500);
  });

  test('range pads at least one viewport on both sides', () => {
    const today = requiredDayIndex('2026-03-10');
    const pxPerDay = 8;
    const viewportPx = 1600;
    const viewportDays = Math.ceil(viewportPx / pxPerDay);
    const range = buildRange([], today, pxPerDay, viewportPx);
    expect(range.start).toBeLessThanOrEqual(today - viewportDays);
    expect(range.end).toBeGreaterThanOrEqual(today + viewportDays);
  });

  test('zoom preset derivation honors tick thresholds and preset scales', () => {
    for (const preset of ROADMAP_ZOOM_PRESETS) {
      expect(deriveZoomPreset(preset.pxPerDay)).toBe(preset.id);
    }
    expect(deriveZoomPreset(18)).toBe('day');
    expect(deriveZoomPreset(17.99)).toBe('week');
    expect(deriveZoomPreset(4.6)).toBe('week');
    expect(deriveZoomPreset(4.59)).toBe('month');
    expect(deriveZoomPreset(1.6)).toBe('month');
    expect(deriveZoomPreset(1.59)).toBe('quarter');
  });

  test('tick kind follows the same thresholds as the preset', () => {
    expect(tickKindFor(48)).toBe('day');
    expect(tickKindFor(18)).toBe('day');
    expect(tickKindFor(17.99)).toBe('week');
    expect(tickKindFor(4.6)).toBe('week');
    expect(tickKindFor(4.59)).toBe('month');
    expect(tickKindFor(1.6)).toBe('month');
    expect(tickKindFor(1.59)).toBe('quarter');
    expect(tickKindFor(0.35)).toBe('quarter');
  });

  test('tick widths sum to the inclusive range length at a non-preset scale', () => {
    const range = buildRange([], requiredDayIndex('2026-03-10'), 6.3);
    const ticks = buildTicks(range);
    const length = range.end - range.start + 1;
    expect(range.tickKind).toBe('week');
    expect(ticks.ticks.reduce((total, tick) => total + tick.width, 0)).toBe(length);
    expect(ticks.band.reduce((total, tick) => total + tick.width, 0)).toBe(length);
    expect(ticks.ticks[0]?.index).toBe(range.start);
    expect(ticks.ticks[ticks.ticks.length - 1]?.index).toBeLessThanOrEqual(range.end);
  });

  test('resize clamps keep start before due', () => {
    expect(clampStart(10, 5)).toBe(5);
    expect(clampStart(4, 5)).toBe(4);
    expect(clampDue(10, 5)).toBe(10);
    expect(clampDue(10, 12)).toBe(12);
  });
});
