import {
  DAY_MS,
  formatTimeline,
  fractionalDay,
  instantAtDayStart,
  instantOfDay,
  localParts,
  monthStartKey,
  quarterStartKey,
  shiftDayKey,
  shiftMonthKey,
  type TimelineLabelStyle,
  truncateLocalGrid,
  weekStartKey,
} from './roadmap-clock';
import type { RoadmapRange, RoadmapTickKind } from './roadmap-time';

export const ROADMAP_HOUR_TICK_MINUTES = 60;

export function minuteStepMinutes(pxPerDay: number): 1 | 5 | 15 {
  if (pxPerDay >= 21_600) {
    return 1;
  }
  if (pxPerDay >= 4_320) {
    return 5;
  }
  return 15;
}

export interface RoadmapTick {
  index: number;
  width: number;
}

export interface RoadmapBandTick extends RoadmapTick {
  label: string;
}

export interface RoadmapVisibleTick extends RoadmapTick {
  label: string;
}

export interface RoadmapTickSlice {
  lead: number;
  trail: number;
  items: RoadmapVisibleTick[];
}

export interface RoadmapBandSlice {
  lead: number;
  trail: number;
  items: RoadmapBandTick[];
}

export interface RoadmapTicks {
  kind: RoadmapTickKind;
  labelEvery: number;
  slice: RoadmapTickSlice;
  band: RoadmapBandSlice;
}

type CalendarTickKind = Exclude<RoadmapTickKind, 'minute' | 'hour'>;

interface TickSeed {
  index: number;
  width: number;
  startMs: number;
}

interface SeedWindow {
  fromMs: number;
  toMs: number;
  rangeStartMs: number;
  rangeEndMs: number;
}

const MINUTES_PER_DAY = 24 * 60;
const MIN_TICK_LABEL_PX = 26;
const MAX_TICK_LABEL_SKIP = 4;

const TICK_LABEL_STYLE: Record<Exclude<RoadmapTickKind, 'quarter'>, TimelineLabelStyle> = {
  minute: 'time',
  hour: 'hour',
  day: 'day',
  week: 'day',
  month: 'monthShort',
};

function isTimeKind(kind: RoadmapTickKind): kind is 'minute' | 'hour' {
  return kind === 'minute' || kind === 'hour';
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

function bandStartKey(dayKey: string, kind: RoadmapTickKind): string {
  if (kind === 'minute' || kind === 'hour') {
    return dayKey;
  }
  if (kind === 'day' || kind === 'week') {
    return monthStartKey(dayKey);
  }
  return `${dayKey.slice(0, 4)}-01-01`;
}

function nextBandKey(key: string, kind: RoadmapTickKind): string {
  if (kind === 'minute' || kind === 'hour') {
    return shiftDayKey(key, 1);
  }
  if (kind === 'day' || kind === 'week') {
    return shiftMonthKey(key, 1);
  }
  return shiftMonthKey(key, 12);
}

function timeSeeds(
  scope: SeedWindow,
  kind: 'minute' | 'hour',
  timeZone: string,
  pxPerDay: number,
): TickSeed[] {
  const stepMinutes = kind === 'minute' ? minuteStepMinutes(pxPerDay) : ROADMAP_HOUR_TICK_MINUTES;
  const stepMs = stepMinutes * 60_000;
  const parts = localParts(timeZone, scope.fromMs);
  let dayKey = parts === null ? '' : parts.dayKey;
  let dayEnd =
    dayKey === '' ? scope.rangeEndMs : instantAtDayStart(timeZone, shiftDayKey(dayKey, 1));
  let cursor = Math.max(scope.rangeStartMs, truncateLocalGrid(scope.fromMs, stepMinutes, timeZone));
  const seeds: TickSeed[] = [];
  while (cursor < scope.toMs) {
    if (cursor >= dayEnd) {
      dayKey = shiftDayKey(dayKey, 1);
      dayEnd = instantAtDayStart(timeZone, shiftDayKey(dayKey, 1));
    }
    const next = Math.min(cursor + stepMs, dayEnd, scope.rangeEndMs);
    seeds.push({ index: fractionalDay(cursor), width: (next - cursor) / DAY_MS, startMs: cursor });
    cursor = next;
  }
  return seeds;
}

function calendarSeeds(scope: SeedWindow, kind: CalendarTickKind, timeZone: string): TickSeed[] {
  const parts = localParts(timeZone, scope.fromMs);
  if (parts === null) {
    return [];
  }
  let key = periodStartKey(parts.dayKey, kind);
  let cursor = Math.max(instantAtDayStart(timeZone, key), scope.rangeStartMs);
  const seeds: TickSeed[] = [];
  while (cursor < scope.toMs) {
    const nextKey = nextPeriodKey(key, kind);
    const next = Math.min(instantAtDayStart(timeZone, nextKey), scope.rangeEndMs);
    seeds.push({ index: fractionalDay(cursor), width: (next - cursor) / DAY_MS, startMs: cursor });
    cursor = next;
    key = nextKey;
  }
  return seeds;
}

function bandSeeds(scope: SeedWindow, kind: RoadmapTickKind, timeZone: string): RoadmapBandTick[] {
  const parts = localParts(timeZone, scope.fromMs);
  if (parts === null) {
    return [];
  }
  let key = bandStartKey(parts.dayKey, kind);
  let cursor = Math.max(instantAtDayStart(timeZone, key), scope.rangeStartMs);
  const seeds: RoadmapBandTick[] = [];
  while (cursor < scope.toMs) {
    const nextKey = nextBandKey(key, kind);
    const next = Math.min(instantAtDayStart(timeZone, nextKey), scope.rangeEndMs);
    seeds.push({
      index: fractionalDay(cursor),
      width: (next - cursor) / DAY_MS,
      label: bandLabel(kind, cursor, timeZone),
    });
    cursor = next;
    key = nextKey;
  }
  return seeds;
}

function bandLabel(kind: RoadmapTickKind, instant: number, timeZone: string): string {
  if (kind === 'minute' || kind === 'hour') {
    return formatTimeline(instant, timeZone, 'weekdayDay');
  }
  if (kind === 'day' || kind === 'week') {
    return formatTimeline(instant, timeZone, 'monthLong');
  }
  return formatTimeline(instant, timeZone, 'year');
}

function labelEveryFor(kind: RoadmapTickKind, pxPerDay: number): number {
  if (kind !== 'minute' && kind !== 'hour') {
    return 1;
  }
  const tickPx =
    kind === 'minute' ? (pxPerDay * minuteStepMinutes(pxPerDay)) / MINUTES_PER_DAY : pxPerDay / 24;
  let every = 1;
  while (every < MAX_TICK_LABEL_SKIP && tickPx * every < MIN_TICK_LABEL_PX) {
    every *= 2;
  }
  return every;
}

function quarterLabel(instant: number, timeZone: string): string {
  const parts = localParts(timeZone, instant);
  if (parts === null) {
    return '';
  }
  return `Q${Math.floor((parts.month - 1) / 3) + 1}`;
}

function instantOfIndex(index: number): number {
  return index * DAY_MS;
}

function tickLabel(kind: RoadmapTickKind, index: number, timeZone: string): string {
  if (kind === 'quarter') {
    return quarterLabel(instantOfIndex(index), timeZone);
  }
  return formatTimeline(instantOfIndex(index), timeZone, TICK_LABEL_STYLE[kind]);
}

function visibleLabel(
  kind: RoadmapTickKind,
  seed: TickSeed,
  labelEvery: number,
  pxPerDay: number,
  timeZone: string,
): string {
  if (labelEvery === 1 || !isTimeKind(kind)) {
    return tickLabel(kind, seed.index, timeZone);
  }
  const parts = localParts(timeZone, seed.startMs);
  if (parts === null) {
    return '';
  }
  const stepMinutes = kind === 'minute' ? minuteStepMinutes(pxPerDay) : ROADMAP_HOUR_TICK_MINUTES;
  const position =
    kind === 'minute' ? Math.round((parts.hours * 60 + parts.minutes) / stepMinutes) : parts.hours;
  return position % labelEvery === 0 ? tickLabel(kind, seed.index, timeZone) : '';
}

function windowedTicks(items: RoadmapVisibleTick[], range: RoadmapRange): RoadmapTickSlice {
  const first = items[0];
  const last = items.at(-1);
  return {
    lead: first === undefined ? range.end - range.start : Math.max(0, first.index - range.start),
    trail: last === undefined ? 0 : Math.max(0, range.end - (last.index + last.width)),
    items,
  };
}

function windowedBands(items: RoadmapBandTick[], range: RoadmapRange): RoadmapBandSlice {
  const first = items[0];
  const last = items.at(-1);
  return {
    lead: first === undefined ? range.end - range.start : Math.max(0, first.index - range.start),
    trail: last === undefined ? 0 : Math.max(0, range.end - (last.index + last.width)),
    items,
  };
}

export function buildTicks(
  range: RoadmapRange,
  timeZone: string,
  window: { start: number; end: number },
): RoadmapTicks {
  const labelEvery = labelEveryFor(range.tickKind, range.pxPerDay);
  const span = range.end - range.start;
  if (!Number.isFinite(window.start) || !Number.isFinite(window.end)) {
    return {
      kind: range.tickKind,
      labelEvery,
      slice: { lead: span, trail: 0, items: [] },
      band: { lead: span, trail: 0, items: [] },
    };
  }
  const from = Math.max(range.start, Math.min(range.end, window.start));
  const to = Math.min(range.end, Math.max(from, window.end));
  const scope: SeedWindow = {
    fromMs: instantOfDay(from),
    toMs: instantOfDay(to),
    rangeStartMs: instantOfDay(range.start),
    rangeEndMs: instantOfDay(range.end),
  };
  const seeds = isTimeKind(range.tickKind)
    ? timeSeeds(scope, range.tickKind, timeZone, range.pxPerDay)
    : calendarSeeds(scope, range.tickKind, timeZone);
  const items: RoadmapVisibleTick[] = [];
  for (const seed of seeds) {
    if (seed.index + seed.width <= from) {
      continue;
    }
    if (seed.index >= to) {
      break;
    }
    items.push({
      index: seed.index,
      width: seed.width,
      label: visibleLabel(range.tickKind, seed, labelEvery, range.pxPerDay, timeZone),
    });
  }
  const bands = bandSeeds(scope, range.tickKind, timeZone);
  return {
    kind: range.tickKind,
    labelEvery,
    slice: windowedTicks(items, range),
    band: windowedBands(bands, range),
  };
}
