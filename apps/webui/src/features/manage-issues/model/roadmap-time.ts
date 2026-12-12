import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { issueIsClosed } from './board-columns';
import {
  DAY_MS,
  dayKeyFromOrdinal,
  dayOrdinalOfKey,
  fractionalDay,
  instantAtDayStart,
  instantOfDay,
  localParts,
  monthStartKey,
  parseInstant,
  quarterStartKey,
  shiftDayKey,
  shiftMonthKey,
  snapInstant,
  truncateLocalGrid,
  weekStartKey,
} from './roadmap-clock';

export type RoadmapTickKind = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'quarter';
export type RoadmapGroupBy = 'none' | 'status' | 'assignee' | 'tree';

export interface RoadmapSettings {
  pxPerDay: number;
  groupBy: RoadmapGroupBy;
  showFinished: boolean;
  showLinks: boolean;
  listWidth: number;
  listOpen: boolean;
}

export const ROADMAP_MIN_PX_PER_DAY = 0.35;
export const ROADMAP_MAX_PX_PER_DAY = 2880;
export const DEFAULT_ROADMAP_PX_PER_DAY = 8;
export const ROADMAP_LIST_DEFAULT_WIDTH = 280;
export const ROADMAP_LIST_MIN_WIDTH = 180;
export const ROADMAP_LIST_MAX_WIDTH = 480;

export const DEFAULT_ROADMAP_SETTINGS: RoadmapSettings = {
  pxPerDay: DEFAULT_ROADMAP_PX_PER_DAY,
  groupBy: 'none',
  showFinished: false,
  showLinks: true,
  listWidth: ROADMAP_LIST_DEFAULT_WIDTH,
  listOpen: true,
};

export interface RoadmapZoomPreset {
  id: RoadmapTickKind;
  label: string;
  pxPerDay: number;
}

export const ROADMAP_ZOOM_PRESETS: RoadmapZoomPreset[] = [
  { id: 'minute', label: 'Minute', pxPerDay: 2160 },
  { id: 'hour', label: 'Hour', pxPerDay: 720 },
  { id: 'day', label: 'Day', pxPerDay: 28 },
  { id: 'week', label: 'Week', pxPerDay: 8 },
  { id: 'month', label: 'Month', pxPerDay: 2.6 },
  { id: 'quarter', label: 'Quarter', pxPerDay: 0.9 },
];

export const clampPxPerDay = (px: number): number =>
  Math.min(ROADMAP_MAX_PX_PER_DAY, Math.max(ROADMAP_MIN_PX_PER_DAY, px));

export function tickKindFor(px: number): RoadmapTickKind {
  if (px >= 2160) {
    return 'minute';
  }
  if (px >= 180) {
    return 'hour';
  }
  if (px >= 18) {
    return 'day';
  }
  if (px >= 4.6) {
    return 'week';
  }
  if (px >= 1.6) {
    return 'month';
  }
  return 'quarter';
}

export function deriveZoomPreset(px: number): RoadmapTickKind {
  return tickKindFor(px);
}

export const clampRoadmapListWidth = (width: number): number =>
  Math.min(ROADMAP_LIST_MAX_WIDTH, Math.max(ROADMAP_LIST_MIN_WIDTH, width));

export const ROADMAP_ROW_HEIGHT = 44;
export const ROADMAP_LANE_HEADER_HEIGHT = 28;
export const ROADMAP_MILESTONE_SIZE = 18;
export const ROADMAP_MIN_BAR_WIDTH = 6;
export const ROADMAP_DROP_LENGTH_DAYS = 7;
export const ROADMAP_WEEKEND_MIN_PX_PER_DAY = 6;
export const ROADMAP_MINUTE_TICK_MINUTES = 15;
export const ROADMAP_HOUR_TICK_MINUTES = 60;
export const ROADMAP_SNAP_MINUTE_MS = 60_000;
export const ROADMAP_SNAP_FIVE_MINUTES_MS = 300_000;
export const ROADMAP_SNAP_QUARTER_HOUR_MS = 900_000;

export interface RoadmapSpan {
  start: number;
  end: number;
  kind: 'bar' | 'milestone';
}

export interface RoadmapRange {
  start: number;
  end: number;
  pxPerDay: number;
  tickKind: RoadmapTickKind;
}

export interface RoadmapDaySpan {
  start: number;
  end: number;
}

type CalendarTickKind = Exclude<RoadmapTickKind, 'minute' | 'hour'>;

const MIN_PAD_DAYS = 14;

const TICK_PERIOD_DAYS: Record<RoadmapTickKind, number> = {
  minute: ROADMAP_MINUTE_TICK_MINUTES / 1440,
  hour: 1 / 24,
  day: 1,
  week: 7,
  month: 31,
  quarter: 92,
};

const SNAP_STEP_MS: Record<RoadmapTickKind, number> = {
  minute: ROADMAP_SNAP_MINUTE_MS,
  hour: ROADMAP_SNAP_FIVE_MINUTES_MS,
  day: ROADMAP_SNAP_QUARTER_HOUR_MS,
  week: DAY_MS,
  month: DAY_MS,
  quarter: DAY_MS,
};

const GRID_STEP_MINUTES: Record<'minute' | 'hour', number> = {
  minute: ROADMAP_MINUTE_TICK_MINUTES,
  hour: ROADMAP_HOUR_TICK_MINUTES,
};

export function issueSpan(issue: IssueRecord, timeZone: string): RoadmapSpan | null {
  const start = parseInstant(issue.startDate, 'start', timeZone);
  const due = parseInstant(issue.dueDate, 'due', timeZone);
  const startDay = start === null ? null : fractionalDay(start);
  const dueDay = due === null ? null : fractionalDay(due);
  if (startDay !== null && dueDay !== null) {
    return startDay <= dueDay
      ? { start: startDay, end: dueDay, kind: 'bar' }
      : { start: dueDay, end: startDay, kind: 'bar' };
  }
  const single = startDay ?? dueDay;
  return single === null ? null : { start: single, end: single, kind: 'milestone' };
}

export function sortByIssueSpan<T extends IssueRecord>(issues: T[], timeZone: string): T[] {
  const spans = new Map<string, RoadmapSpan | null>(
    issues.map((issue) => [issue.id, issueSpan(issue, timeZone)]),
  );
  return [...issues].sort((left, right) => {
    const leftSpan = spans.get(left.id) ?? null;
    const rightSpan = spans.get(right.id) ?? null;
    const leftStart = leftSpan?.start ?? Number.MAX_SAFE_INTEGER;
    const rightStart = rightSpan?.start ?? Number.MAX_SAFE_INTEGER;
    if (leftStart !== rightStart) {
      return leftStart - rightStart;
    }
    const leftEnd = leftSpan?.end ?? Number.MAX_SAFE_INTEGER;
    const rightEnd = rightSpan?.end ?? Number.MAX_SAFE_INTEGER;
    if (leftEnd !== rightEnd) {
      return leftEnd - rightEnd;
    }
    return left.title.localeCompare(right.title);
  });
}

export function barLeft(span: RoadmapSpan, rangeStart: number, pxPerDay: number): number {
  if (span.kind === 'milestone') {
    return (span.start - rangeStart) * pxPerDay - ROADMAP_MILESTONE_SIZE / 2;
  }
  return (span.start - rangeStart) * pxPerDay;
}

export function barWidth(span: RoadmapSpan, pxPerDay: number): number {
  if (span.kind === 'milestone') {
    return ROADMAP_MILESTONE_SIZE;
  }
  return Math.max((span.end - span.start) * pxPerDay, ROADMAP_MIN_BAR_WIDTH);
}

function periodStartKey(dayKey: string, kind: CalendarTickKind): string {
  if (kind === 'week') {
    return weekStartKey(dayKey);
  }
  if (kind === 'month') {
    return monthStartKey(dayKey);
  }
  if (kind === 'quarter') {
    return quarterStartKey(dayKey);
  }
  return dayKey;
}

function nextPeriodKey(dayKey: string, kind: CalendarTickKind): string {
  if (kind === 'week') {
    return shiftDayKey(dayKey, 7);
  }
  if (kind === 'month') {
    return shiftMonthKey(dayKey, 1);
  }
  if (kind === 'quarter') {
    return shiftMonthKey(dayKey, 3);
  }
  return shiftDayKey(dayKey, 1);
}

function snapRangeStart(instant: number, kind: RoadmapTickKind, timeZone: string): number {
  const whole = Math.round(instant);
  if (kind === 'minute' || kind === 'hour') {
    return truncateLocalGrid(whole, GRID_STEP_MINUTES[kind], timeZone);
  }
  const parts = localParts(timeZone, whole);
  if (parts === null) {
    return whole;
  }
  return instantAtDayStart(timeZone, periodStartKey(parts.dayKey, kind));
}

function snapRangeEnd(instant: number, kind: RoadmapTickKind, timeZone: string): number {
  const whole = Math.round(instant);
  if (kind === 'minute' || kind === 'hour') {
    const step = GRID_STEP_MINUTES[kind];
    const truncated = truncateLocalGrid(whole, step, timeZone);
    return truncated === whole ? whole : truncateLocalGrid(whole + step * 60_000, step, timeZone);
  }
  const parts = localParts(timeZone, whole);
  if (parts === null) {
    return whole;
  }
  const startKey = periodStartKey(parts.dayKey, kind);
  const boundary = instantAtDayStart(timeZone, startKey);
  return boundary >= whole ? boundary : instantAtDayStart(timeZone, nextPeriodKey(startKey, kind));
}

export function buildRange(
  issues: IssueRecord[],
  now: number,
  pxPerDay: number,
  viewportPx: number,
  timeZone: string,
): RoadmapRange {
  const tickKind = tickKindFor(pxPerDay);
  const viewportDays = viewportPx > 0 ? viewportPx / pxPerDay : 0;
  const pad = Math.max(MIN_PAD_DAYS + TICK_PERIOD_DAYS[tickKind], viewportDays);
  let first = now;
  let last = now;
  for (const issue of issues) {
    const span = issueSpan(issue, timeZone);
    if (span === null) {
      continue;
    }
    first = Math.min(first, span.start);
    last = Math.max(last, span.end);
  }
  return {
    start: fractionalDay(snapRangeStart(instantOfDay(first - pad), tickKind, timeZone)),
    end: fractionalDay(snapRangeEnd(instantOfDay(last + pad), tickKind, timeZone)),
    pxPerDay,
    tickKind,
  };
}

export function weekendSpans(range: RoadmapRange, timeZone: string): RoadmapDaySpan[] {
  const rangeStart = instantOfDay(range.start);
  const rangeEnd = instantOfDay(range.end);
  const firstParts = localParts(timeZone, rangeStart);
  if (firstParts === null) {
    return [];
  }
  const firstOrdinal = dayOrdinalOfKey(firstParts.dayKey);
  const dayCount = Math.ceil(range.end - range.start) + 2;
  const spans: RoadmapDaySpan[] = [];
  let cursor = instantAtDayStart(timeZone, firstParts.dayKey);
  for (let step = 0; step < dayCount && cursor < rangeEnd; step += 1) {
    const next = nextMidnight(timeZone, cursor, firstOrdinal + step);
    const weekday = (firstOrdinal + step + 4) % 7;
    if (weekday === 0 || weekday === 6) {
      spans.push({
        start: fractionalDay(Math.max(cursor, rangeStart)),
        end: fractionalDay(Math.min(next, rangeEnd)),
      });
    }
    cursor = next;
  }
  return spans;
}

function nextMidnight(timeZone: string, cursor: number, ordinal: number): number {
  const guess = cursor + DAY_MS;
  const parts = localParts(timeZone, guess);
  if (parts !== null && parts.hours === 0 && parts.minutes === 0 && parts.seconds === 0) {
    return guess;
  }
  return instantAtDayStart(timeZone, dayKeyFromOrdinal(ordinal + 1));
}

export function isOverdue(
  issue: IssueRecord,
  statuses: BoardStatus[],
  now: number,
  timeZone: string,
): boolean {
  const due = parseInstant(issue.dueDate, 'due', timeZone);
  return due !== null && due < instantOfDay(now) && !issueIsClosed(issue, statuses);
}

export function overdueLabel(overdueMs: number): string {
  const hours = overdueMs / 3_600_000;
  if (hours >= 24) {
    return `${Math.floor(hours / 24)}d overdue`;
  }
  return `${Math.max(1, Math.floor(hours))}h overdue`;
}

export function snapStepMs(pxPerDay: number): number {
  return SNAP_STEP_MS[tickKindFor(pxPerDay)];
}

export function snapDay(day: number, pxPerDay: number, timeZone: string): number {
  const step = snapStepMs(pxPerDay);
  return fractionalDay(snapInstant(Math.round(instantOfDay(day)), step, timeZone));
}

export function clampStart(start: number, due: number | null): number {
  return due !== null && start > due ? due : start;
}

export function clampDue(start: number | null, due: number): number {
  return start !== null && due < start ? start : due;
}
