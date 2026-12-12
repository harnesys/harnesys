import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { dayKeyInTimeZone } from '@/shared/lib/time-zone';
import { issueIsClosed } from './board-columns';

export type RoadmapTickKind = 'day' | 'week' | 'month' | 'quarter';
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
export const ROADMAP_MAX_PX_PER_DAY = 48;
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
  { id: 'day', label: 'Day', pxPerDay: 28 },
  { id: 'week', label: 'Week', pxPerDay: 8 },
  { id: 'month', label: 'Month', pxPerDay: 2.6 },
  { id: 'quarter', label: 'Quarter', pxPerDay: 0.9 },
];

export const clampPxPerDay = (px: number): number =>
  Math.min(ROADMAP_MAX_PX_PER_DAY, Math.max(ROADMAP_MIN_PX_PER_DAY, px));

export function tickKindFor(px: number): RoadmapTickKind {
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
export const DAY_MS = 86_400_000;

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

export interface RoadmapTick {
  index: number;
  label: string;
  width: number;
}

export interface RoadmapTicks {
  band: RoadmapTick[];
  ticks: RoadmapTick[];
}

const MIN_PAD_DAYS = 14;

const TICK_DAYS: Record<RoadmapTickKind, number> = {
  day: 1,
  week: 7,
  month: 31,
  quarter: 92,
};

function dayIndexFromParts(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function partsOfDay(index: number) {
  const date = new Date(index * DAY_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: date.getUTCDay(),
  };
}

function monthLabel(index: number, style: 'short' | 'long'): string {
  return new Intl.DateTimeFormat('en-US', { month: style, timeZone: 'UTC' }).format(
    new Date(index * DAY_MS),
  );
}

function yearLabel(index: number): string {
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'UTC' }).format(
    new Date(index * DAY_MS),
  );
}

export function dayIndex(value: string | null): number | null {
  if (value === null || value === '') {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return dayIndexFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function dayKeyOf(index: number): string {
  const parts = partsOfDay(index);
  const month = String(parts.month).padStart(2, '0');
  const day = String(parts.day).padStart(2, '0');
  return `${parts.year}-${month}-${day}`;
}

export function addDays(index: number, days: number): number {
  return index + days;
}

export function todayIndex(timeZone: string, now: Date = new Date()): number {
  return Math.floor(Date.parse(`${dayKeyInTimeZone(timeZone, now)}T00:00:00.000Z`) / DAY_MS);
}

export function issueSpan(issue: IssueRecord): RoadmapSpan | null {
  const start = dayIndex(issue.startDate);
  const due = dayIndex(issue.dueDate);
  if (start !== null && due !== null) {
    return start <= due
      ? { start, end: due, kind: 'bar' }
      : { start: due, end: start, kind: 'bar' };
  }
  const single = start ?? due;
  return single === null ? null : { start: single, end: single, kind: 'milestone' };
}

export function compareIssueSpanOrder(left: IssueRecord, right: IssueRecord): number {
  const leftSpan = issueSpan(left);
  const rightSpan = issueSpan(right);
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
}

export function barLeft(span: RoadmapSpan, rangeStart: number, pxPerDay: number): number {
  if (span.kind === 'milestone') {
    return (span.start - rangeStart) * pxPerDay + pxPerDay / 2 - ROADMAP_MILESTONE_SIZE / 2;
  }
  return (span.start - rangeStart) * pxPerDay;
}

export function barWidth(span: RoadmapSpan, pxPerDay: number): number {
  if (span.kind === 'milestone') {
    return ROADMAP_MILESTONE_SIZE;
  }
  return Math.max((span.end - span.start + 1) * pxPerDay, ROADMAP_MIN_BAR_WIDTH);
}

function snapTickStart(index: number, tickKind: RoadmapTickKind): number {
  if (tickKind === 'day') {
    return index;
  }
  const parts = partsOfDay(index);
  if (tickKind === 'week') {
    return index - ((parts.weekday + 6) % 7);
  }
  if (tickKind === 'month') {
    return dayIndexFromParts(parts.year, parts.month, 1);
  }
  return dayIndexFromParts(parts.year, parts.month - ((parts.month - 1) % 3), 1);
}

function snapTickEnd(index: number, tickKind: RoadmapTickKind): number {
  if (tickKind === 'day') {
    return index;
  }
  const start = snapTickStart(index, tickKind);
  const parts = partsOfDay(start);
  if (tickKind === 'week') {
    return start + 6;
  }
  if (tickKind === 'month') {
    return dayIndexFromParts(parts.year, parts.month + 1, 1) - 1;
  }
  return dayIndexFromParts(parts.year, parts.month + 3, 1) - 1;
}

export function buildRange(
  issues: IssueRecord[],
  today: number,
  pxPerDay: number,
  viewportPx: number = 0,
): RoadmapRange {
  const tickKind = tickKindFor(pxPerDay);
  const tickDays = TICK_DAYS[tickKind];
  const viewportDays = viewportPx > 0 ? Math.ceil(viewportPx / pxPerDay) : 0;
  const pad = Math.max(MIN_PAD_DAYS + tickDays, viewportDays);
  const spans = issues.map(issueSpan).filter((span): span is RoadmapSpan => span !== null);
  if (spans.length === 0) {
    return {
      start: snapTickStart(today - pad, tickKind),
      end: snapTickEnd(today + pad, tickKind),
      pxPerDay,
      tickKind,
    };
  }
  let first = today;
  let last = today;
  for (const span of spans) {
    first = Math.min(first, span.start);
    last = Math.max(last, span.end);
  }
  return {
    start: snapTickStart(first - pad, tickKind),
    end: snapTickEnd(last + pad, tickKind),
    pxPerDay,
    tickKind,
  };
}

interface TickSeed extends RoadmapTick {
  bandKey: string;
  bandLabel: string;
}

function toTicks(seeds: TickSeed[]): RoadmapTicks {
  const ticks: RoadmapTick[] = [];
  const band: RoadmapTick[] = [];
  let bandKey: string | null = null;
  for (const seed of seeds) {
    ticks.push({ index: seed.index, label: seed.label, width: seed.width });
    const last = band[band.length - 1];
    if (last !== undefined && bandKey === seed.bandKey) {
      band[band.length - 1] = { ...last, width: last.width + seed.width };
      continue;
    }
    bandKey = seed.bandKey;
    band.push({ index: seed.index, label: seed.bandLabel, width: seed.width });
  }
  return { band, ticks };
}

function buildSeeds(range: RoadmapRange): TickSeed[] {
  const seeds: TickSeed[] = [];
  if (range.tickKind === 'day' || range.tickKind === 'week') {
    const step = range.tickKind === 'day' ? 1 : 7;
    for (let index = range.start; index <= range.end; index += step) {
      const parts = partsOfDay(index);
      seeds.push({
        index,
        label: String(parts.day),
        width: Math.min(step, range.end - index + 1),
        bandKey: `${parts.year}-${parts.month}`,
        bandLabel: monthLabel(index, 'long'),
      });
    }
    return seeds;
  }
  let cursor = range.start;
  while (cursor <= range.end) {
    const parts = partsOfDay(cursor);
    const periodEnd =
      range.tickKind === 'month'
        ? dayIndexFromParts(parts.year, parts.month + 1, 1) - 1
        : dayIndexFromParts(parts.year, parts.month + 3, 1) - 1;
    const quarter = Math.floor((parts.month - 1) / 3) + 1;
    seeds.push({
      index: cursor,
      label: range.tickKind === 'month' ? monthLabel(cursor, 'short') : `Q${quarter}`,
      width: Math.min(periodEnd, range.end) - cursor + 1,
      bandKey: String(parts.year),
      bandLabel: yearLabel(cursor),
    });
    cursor = periodEnd + 1;
  }
  return seeds;
}

export function buildTicks(range: RoadmapRange): RoadmapTicks {
  return toTicks(buildSeeds(range));
}

export function weekendDays(range: RoadmapRange): number[] {
  const days: number[] = [];
  for (let index = range.start; index <= range.end; index += 1) {
    const weekday = new Date(index * DAY_MS).getUTCDay();
    if (weekday === 0 || weekday === 6) {
      days.push(index);
    }
  }
  return days;
}

export function isOverdue(issue: IssueRecord, statuses: BoardStatus[], today: number): boolean {
  const due = dayIndex(issue.dueDate);
  return due !== null && due < today && !issueIsClosed(issue, statuses);
}

export function clampStart(start: number, due: number | null): number {
  return due !== null && start > due ? due : start;
}

export function clampDue(start: number | null, due: number): number {
  return start !== null && due < start ? start : due;
}
