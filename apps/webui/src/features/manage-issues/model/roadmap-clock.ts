import { isDateOnlyValue } from '@/shared/lib/time-zone';

export const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export type DateEdge = 'start' | 'due';

export type TimelineLabelStyle =
  | 'time'
  | 'hour'
  | 'day'
  | 'weekdayDay'
  | 'monthShort'
  | 'monthLong'
  | 'year'
  | 'date'
  | 'dateTime';

export interface LocalParts {
  dayKey: string;
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  weekday: number;
}

interface LocalTime {
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
}

const LOCALE = 'en-US';

const LABEL_OPTIONS: Record<Exclude<TimelineLabelStyle, 'dateTime'>, Intl.DateTimeFormatOptions> = {
  time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  hour: { hour: '2-digit', hourCycle: 'h23' },
  day: { day: 'numeric' },
  weekdayDay: { weekday: 'short', month: 'short', day: 'numeric' },
  monthShort: { month: 'short' },
  monthLong: { month: 'long' },
  year: { year: 'numeric' },
  date: { month: 'short', day: 'numeric' },
};

const PARTS_OPTIONS: Intl.DateTimeFormatOptions = {
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
};

const DUE_EDGE_TIME: LocalTime = { hours: 23, minutes: 59, seconds: 59, milliseconds: 999 };

const labelFormatters = new Map<string, Intl.DateTimeFormat>();
const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function labelFormatter(
  timeZone: string,
  style: Exclude<TimelineLabelStyle, 'dateTime'>,
): Intl.DateTimeFormat {
  const key = `${timeZone}/${style}`;
  const cached = labelFormatters.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const created = new Intl.DateTimeFormat(LOCALE, { ...LABEL_OPTIONS[style], timeZone });
  labelFormatters.set(key, created);
  return created;
}

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = partsFormatters.get(timeZone);
  if (cached !== undefined) {
    return cached;
  }
  const created = new Intl.DateTimeFormat(LOCALE, { ...PARTS_OPTIONS, timeZone });
  partsFormatters.set(timeZone, created);
  return created;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function readNumber(parts: Intl.DateTimeFormatPart[], type: string): number {
  const entry = parts.find((part) => part.type === type);
  const value = entry === undefined ? Number.NaN : Number.parseInt(entry.value, 10);
  return Number.isNaN(value) ? 0 : value;
}

export function formatTimeline(
  instant: number,
  timeZone: string,
  style: TimelineLabelStyle,
): string {
  if (style === 'dateTime') {
    const date = labelFormatter(timeZone, 'date').format(instant);
    const time = labelFormatter(timeZone, 'time').format(instant);
    return `${date} at ${time}`;
  }
  return labelFormatter(timeZone, style).format(instant);
}

export function localParts(timeZone: string, instant: number): LocalParts | null {
  if (!Number.isFinite(instant)) {
    return null;
  }
  const parts = partsFormatter(timeZone).formatToParts(instant);
  const year = readNumber(parts, 'year');
  const month = readNumber(parts, 'month');
  const day = readNumber(parts, 'day');
  return {
    dayKey: `${year}-${pad(month)}-${pad(day)}`,
    year,
    month,
    day,
    hours: readNumber(parts, 'hour'),
    minutes: readNumber(parts, 'minute'),
    seconds: readNumber(parts, 'second'),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

function offsetMinutesAt(timeZone: string, instant: number): number {
  const parts = localParts(timeZone, instant);
  if (parts === null) {
    return 0;
  }
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hours,
    parts.minutes,
    parts.seconds,
  );
  return Math.round((asUtc - Math.floor(instant)) / MINUTE_MS);
}

interface DayKeyParts {
  year: number;
  month: number;
  day: number;
}

function dayKeyParts(dayKey: string): DayKeyParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (match === null) {
    return null;
  }
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function dayKeyOfUtcDay(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10);
}

export function shiftDayKey(dayKey: string, days: number): string {
  const parts = dayKeyParts(dayKey);
  if (parts === null) {
    return dayKey;
  }
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return date.toISOString().slice(0, 10);
}

export function shiftMonthKey(dayKey: string, months: number): string {
  const parts = dayKeyParts(dayKey);
  if (parts === null) {
    return dayKey;
  }
  const total = parts.year * 12 + (parts.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return dayKeyOfUtcDay(year, month, 1);
}

export function monthStartKey(dayKey: string): string {
  const parts = dayKeyParts(dayKey);
  if (parts === null) {
    return dayKey;
  }
  return dayKeyOfUtcDay(parts.year, parts.month, 1);
}

export function quarterStartKey(dayKey: string): string {
  const parts = dayKeyParts(dayKey);
  if (parts === null) {
    return dayKey;
  }
  return dayKeyOfUtcDay(parts.year, parts.month - ((parts.month - 1) % 3), 1);
}

function weekdayOfDayKey(dayKey: string): number {
  const parts = dayKeyParts(dayKey);
  if (parts === null) {
    return 0;
  }
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

export function dayOrdinalOfKey(dayKey: string): number {
  const parts = dayKeyParts(dayKey);
  if (parts === null) {
    return Number.NaN;
  }
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}

export function dayKeyFromOrdinal(ordinal: number): string {
  return new Date(ordinal * DAY_MS).toISOString().slice(0, 10);
}

export function weekStartKey(dayKey: string): string {
  return shiftDayKey(dayKey, -((weekdayOfDayKey(dayKey) + 6) % 7));
}

function instantAtLocalTime(timeZone: string, dayKey: string, time: LocalTime): number {
  const parts = dayKeyParts(dayKey);
  if (parts === null) {
    return Number.NaN;
  }
  const base = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    time.hours,
    time.minutes,
    time.seconds,
    time.milliseconds,
  );
  let candidate = base - offsetMinutesAt(timeZone, base) * MINUTE_MS;
  for (let step = 0; step < 4; step += 1) {
    const next = base - offsetMinutesAt(timeZone, candidate) * MINUTE_MS;
    if (next === candidate) {
      break;
    }
    candidate = next;
  }
  return candidate;
}

const dayEdgeCache = new Map<string, number>();
const DAY_EDGE_CACHE_LIMIT = 4096;

function cachedDayInstant(timeZone: string, dayKey: string, edge: DateEdge): number {
  const key = `${timeZone}/${edge}/${dayKey}`;
  const cached = dayEdgeCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const instant =
    edge === 'start'
      ? instantAtLocalTime(timeZone, dayKey, {
          hours: 0,
          minutes: 0,
          seconds: 0,
          milliseconds: 0,
        })
      : instantAtLocalTime(timeZone, dayKey, DUE_EDGE_TIME);
  if (dayEdgeCache.size >= DAY_EDGE_CACHE_LIMIT) {
    dayEdgeCache.clear();
  }
  dayEdgeCache.set(key, instant);
  return instant;
}

export function instantAtDayStart(timeZone: string, dayKey: string): number {
  return cachedDayInstant(timeZone, dayKey, 'start');
}

export function parseInstant(
  value: string | null,
  edge: DateEdge,
  timeZone: string,
): number | null {
  if (value === null || value === '') {
    return null;
  }
  if (isDateOnlyValue(value)) {
    const instant = cachedDayInstant(timeZone, value, edge);
    return Number.isFinite(instant) ? instant : null;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function addLocalDays(instant: number, days: number, timeZone: string): number {
  const parts = localParts(timeZone, instant);
  if (parts === null) {
    return instant + days * DAY_MS;
  }
  return instantAtLocalTime(timeZone, shiftDayKey(parts.dayKey, days), {
    hours: parts.hours,
    minutes: parts.minutes,
    seconds: parts.seconds,
    milliseconds: Math.floor(instant) % 1000,
  });
}

export function truncateLocalGrid(instant: number, stepMinutes: number, timeZone: string): number {
  const parts = localParts(timeZone, instant);
  if (parts === null) {
    return instant;
  }
  const whole = Math.floor(instant);
  const remainder = parts.minutes % stepMinutes;
  return whole - remainder * MINUTE_MS - parts.seconds * 1000 - (whole % 1000);
}

function snapToLocalDay(instant: number, timeZone: string): number {
  const parts = localParts(timeZone, instant);
  if (parts === null) {
    return instant;
  }
  const current = instantAtDayStart(timeZone, parts.dayKey);
  const next = instantAtDayStart(timeZone, shiftDayKey(parts.dayKey, 1));
  return instant - current <= next - instant ? current : next;
}

export function snapInstant(instant: number, incrementMs: number, timeZone: string): number {
  if (incrementMs >= DAY_MS) {
    return snapToLocalDay(instant, timeZone);
  }
  return Math.round(instant / incrementMs) * incrementMs;
}

export function fractionalDay(instant: number): number {
  return instant / DAY_MS;
}

export function instantOfDay(day: number): number {
  return day * DAY_MS;
}
