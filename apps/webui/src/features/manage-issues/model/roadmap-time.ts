import type { BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import { dayKeyInTimeZone } from '@/shared/lib/time-zone';
import { issueIsClosed, sortedStatuses } from './board-columns';

export type RoadmapZoom = 'day' | 'week' | 'month' | 'quarter';
export type RoadmapGroupBy = 'none' | 'status' | 'assignee';

export interface RoadmapSettings {
  zoom: RoadmapZoom;
  groupBy: RoadmapGroupBy;
  showFinished: boolean;
}

export const DEFAULT_ROADMAP_SETTINGS: RoadmapSettings = {
  zoom: 'week',
  groupBy: 'none',
  showFinished: false,
};

export const ROADMAP_LEFT_WIDTH = 280;
export const ROADMAP_ROW_HEIGHT = 44;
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

export interface RoadmapLane {
  key: string;
  label: string;
  issues: IssueRecord[];
}

const MIN_PAD_DAYS = 14;
const UNASSIGNED_KEY = '__unassigned';

const ZOOM_CONFIG: Record<RoadmapZoom, { pxPerDay: number; tickDays: number }> = {
  day: { pxPerDay: 28, tickDays: 1 },
  week: { pxPerDay: 8, tickDays: 7 },
  month: { pxPerDay: 2.6, tickDays: 31 },
  quarter: { pxPerDay: 0.9, tickDays: 92 },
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

function snapTickStart(index: number, zoom: RoadmapZoom): number {
  if (zoom === 'day') {
    return index;
  }
  const parts = partsOfDay(index);
  if (zoom === 'week') {
    return index - ((parts.weekday + 6) % 7);
  }
  if (zoom === 'month') {
    return dayIndexFromParts(parts.year, parts.month, 1);
  }
  return dayIndexFromParts(parts.year, parts.month - ((parts.month - 1) % 3), 1);
}

function snapTickEnd(index: number, zoom: RoadmapZoom): number {
  if (zoom === 'day') {
    return index;
  }
  const start = snapTickStart(index, zoom);
  const parts = partsOfDay(start);
  if (zoom === 'week') {
    return start + 6;
  }
  if (zoom === 'month') {
    return dayIndexFromParts(parts.year, parts.month + 1, 1) - 1;
  }
  return dayIndexFromParts(parts.year, parts.month + 3, 1) - 1;
}

export function buildRange(issues: IssueRecord[], today: number, zoom: RoadmapZoom): RoadmapRange {
  const { pxPerDay, tickDays } = ZOOM_CONFIG[zoom];
  const spans = issues.map(issueSpan).filter((span): span is RoadmapSpan => span !== null);
  if (spans.length === 0) {
    return {
      start: snapTickStart(today - MIN_PAD_DAYS, zoom),
      end: snapTickEnd(today + MIN_PAD_DAYS, zoom),
      pxPerDay,
    };
  }
  let first = today;
  let last = today;
  for (const span of spans) {
    first = Math.min(first, span.start);
    last = Math.max(last, span.end);
  }
  const pad = MIN_PAD_DAYS + tickDays;
  return { start: snapTickStart(first - pad, zoom), end: snapTickEnd(last + pad, zoom), pxPerDay };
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

function buildSeeds(range: RoadmapRange, zoom: RoadmapZoom): TickSeed[] {
  const seeds: TickSeed[] = [];
  if (zoom === 'day' || zoom === 'week') {
    const step = zoom === 'day' ? 1 : 7;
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
      zoom === 'month'
        ? dayIndexFromParts(parts.year, parts.month + 1, 1) - 1
        : dayIndexFromParts(parts.year, parts.month + 3, 1) - 1;
    const quarter = Math.floor((parts.month - 1) / 3) + 1;
    seeds.push({
      index: cursor,
      label: zoom === 'month' ? monthLabel(cursor, 'short') : `Q${quarter}`,
      width: Math.min(periodEnd, range.end) - cursor + 1,
      bandKey: String(parts.year),
      bandLabel: yearLabel(cursor),
    });
    cursor = periodEnd + 1;
  }
  return seeds;
}

export function buildTicks(range: RoadmapRange, zoom: RoadmapZoom): RoadmapTicks {
  return toTicks(buildSeeds(range, zoom));
}

function sortBySpan(issues: IssueRecord[]): IssueRecord[] {
  return [...issues].sort((left, right) => {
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
  });
}

function statusLanes(issues: IssueRecord[], statuses: BoardStatus[]): RoadmapLane[] {
  const grouped = new Map<string, IssueRecord[]>();
  for (const issue of issues) {
    const laneIssues = grouped.get(issue.statusKey);
    if (laneIssues === undefined) {
      grouped.set(issue.statusKey, [issue]);
      continue;
    }
    laneIssues.push(issue);
  }
  const lanes: RoadmapLane[] = [];
  for (const status of sortedStatuses(statuses)) {
    const laneIssues = grouped.get(status.key);
    if (laneIssues === undefined) {
      continue;
    }
    grouped.delete(status.key);
    lanes.push({
      key: status.key,
      label: status.label,
      issues: sortBySpan(laneIssues),
    });
  }
  const unknown = [...grouped.entries()].sort(([left], [right]) => left.localeCompare(right));
  for (const [key, laneIssues] of unknown) {
    lanes.push({ key, label: key, issues: sortBySpan(laneIssues) });
  }
  return lanes;
}

function assigneeLanes(issues: IssueRecord[]): RoadmapLane[] {
  const grouped = new Map<string, { label: string; issues: IssueRecord[] }>();
  for (const issue of issues) {
    const key = issue.assignee?.id ?? UNASSIGNED_KEY;
    const lane = grouped.get(key);
    if (lane === undefined) {
      grouped.set(key, {
        label: issue.assignee?.displayName ?? 'Unassigned',
        issues: [issue],
      });
      continue;
    }
    lane.issues.push(issue);
  }
  return [...grouped.entries()]
    .map(([key, lane]) => ({
      key,
      label: lane.label,
      issues: sortBySpan(lane.issues),
    }))
    .sort((left, right) => {
      if (left.key === UNASSIGNED_KEY) {
        return 1;
      }
      if (right.key === UNASSIGNED_KEY) {
        return -1;
      }
      return left.label.localeCompare(right.label);
    });
}

export function buildLanes(
  issues: IssueRecord[],
  groupBy: RoadmapGroupBy,
  statuses: BoardStatus[],
): RoadmapLane[] {
  if (groupBy === 'status') {
    return statusLanes(issues, statuses);
  }
  if (groupBy === 'assignee') {
    return assigneeLanes(issues);
  }
  return [{ key: 'all', label: 'All issues', issues: sortBySpan(issues) }];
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
