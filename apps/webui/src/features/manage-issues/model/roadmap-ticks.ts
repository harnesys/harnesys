import {
  DAY_MS,
  formatTimeline,
  fractionalDay,
  instantAtDayStart,
  localParts,
  monthStartKey,
  quarterStartKey,
  shiftDayKey,
  shiftMonthKey,
  type TimelineLabelStyle,
  weekStartKey,
} from './roadmap-clock';
import {
  ROADMAP_HOUR_TICK_MINUTES,
  ROADMAP_MINUTE_TICK_MINUTES,
  type RoadmapRange,
  type RoadmapTickKind,
} from './roadmap-time';

export interface RoadmapTick {
  index: number;
  width: number;
}

export interface RoadmapBandTick extends RoadmapTick {
  label: string;
}

export interface RoadmapTicks {
  kind: RoadmapTickKind;
  band: RoadmapBandTick[];
  ticks: RoadmapTick[];
  labelEvery: number;
}

export interface RoadmapVisibleTick extends RoadmapTick {
  label: string;
}

export interface RoadmapTickSlice {
  lead: number;
  trail: number;
  items: RoadmapVisibleTick[];
}

type CalendarTickKind = Exclude<RoadmapTickKind, 'minute' | 'hour'>;

interface TickSeed {
  index: number;
  width: number;
  bandKey: string;
}

const MINUTES_PER_DAY = 24 * 60;
const MIN_TICK_LABEL_PX = 26;
const MAX_TICK_LABEL_SKIP = 4;
const MINUTE_STEP_MS = ROADMAP_MINUTE_TICK_MINUTES * 60_000;
const HOUR_STEP_MS = ROADMAP_HOUR_TICK_MINUTES * 60_000;

const TICK_LABEL_STYLE: Record<Exclude<RoadmapTickKind, 'quarter'>, TimelineLabelStyle> = {
  minute: 'time',
  hour: 'hour',
  day: 'day',
  week: 'day',
  month: 'monthShort',
};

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

function bandKeyOf(dayKey: string, kind: CalendarTickKind): string {
  return kind === 'day' || kind === 'week' ? dayKey.slice(0, 7) : dayKey.slice(0, 4);
}

function timeSeeds(
  start: number,
  end: number,
  kind: 'minute' | 'hour',
  timeZone: string,
): TickSeed[] {
  const stepMs = kind === 'minute' ? MINUTE_STEP_MS : HOUR_STEP_MS;
  const seeds: TickSeed[] = [];
  let cursor = start;
  const parts = localParts(timeZone, cursor);
  let dayKey = parts === null ? '' : parts.dayKey;
  let dayEnd = dayKey === '' ? end : instantAtDayStart(timeZone, shiftDayKey(dayKey, 1));
  while (cursor < end) {
    if (cursor >= dayEnd) {
      dayKey = shiftDayKey(dayKey, 1);
      dayEnd = instantAtDayStart(timeZone, shiftDayKey(dayKey, 1));
    }
    const next = Math.min(cursor + stepMs, end);
    seeds.push({ index: fractionalDay(cursor), width: (next - cursor) / DAY_MS, bandKey: dayKey });
    cursor = next;
  }
  return seeds;
}

function calendarSeeds(
  start: number,
  end: number,
  kind: CalendarTickKind,
  timeZone: string,
): TickSeed[] {
  const parts = localParts(timeZone, start);
  if (parts === null) {
    return [];
  }
  const seeds: TickSeed[] = [];
  let key = periodStartKey(parts.dayKey, kind);
  let cursor = Math.max(instantAtDayStart(timeZone, key), start);
  while (cursor < end) {
    const nextKey = nextPeriodKey(key, kind);
    const next = Math.min(instantAtDayStart(timeZone, nextKey), end);
    seeds.push({
      index: fractionalDay(cursor),
      width: (next - cursor) / DAY_MS,
      bandKey: bandKeyOf(key, kind),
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

function toBand(seeds: TickSeed[], kind: RoadmapTickKind, timeZone: string): RoadmapBandTick[] {
  const band: RoadmapBandTick[] = [];
  let bandKey: string | null = null;
  for (const seed of seeds) {
    const current = band.at(-1);
    if (current !== undefined && bandKey === seed.bandKey) {
      band[band.length - 1] = { ...current, width: current.width + seed.width };
      continue;
    }
    bandKey = seed.bandKey;
    band.push({
      index: seed.index,
      width: seed.width,
      label: bandLabel(kind, instantOfIndex(seed.index), timeZone),
    });
  }
  return band;
}

function labelEveryFor(kind: RoadmapTickKind, pxPerDay: number): number {
  if (kind !== 'minute' && kind !== 'hour') {
    return 1;
  }
  const tickPx =
    kind === 'minute' ? (pxPerDay * ROADMAP_MINUTE_TICK_MINUTES) / MINUTES_PER_DAY : pxPerDay / 24;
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

export function buildTicks(range: RoadmapRange, timeZone: string): RoadmapTicks {
  const start = Math.round(instantOfIndex(range.start));
  const end = Math.round(instantOfIndex(range.end));
  const seeds =
    range.tickKind === 'minute' || range.tickKind === 'hour'
      ? timeSeeds(start, end, range.tickKind, timeZone)
      : calendarSeeds(start, end, range.tickKind, timeZone);
  return {
    kind: range.tickKind,
    band: toBand(seeds, range.tickKind, timeZone),
    ticks: seeds.map((seed) => ({ index: seed.index, width: seed.width })),
    labelEvery: labelEveryFor(range.tickKind, range.pxPerDay),
  };
}

export function sliceTicks(
  ticks: RoadmapTicks,
  from: number,
  to: number,
  timeZone: string,
): RoadmapTickSlice {
  const items: RoadmapVisibleTick[] = [];
  let lead = 0;
  let trail = 0;
  for (const [position, tick] of ticks.ticks.entries()) {
    if (tick.index + tick.width <= from) {
      lead += tick.width;
      continue;
    }
    if (tick.index >= to) {
      trail += tick.width;
      continue;
    }
    items.push({
      index: tick.index,
      width: tick.width,
      label: position % ticks.labelEvery === 0 ? tickLabel(ticks.kind, tick.index, timeZone) : '',
    });
  }
  return { lead, trail, items };
}
