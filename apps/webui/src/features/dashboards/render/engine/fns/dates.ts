import type { ExprFn } from './types.ts';
import { toNumber } from './values.ts';

const DATE_UNITS = ['second', 'minute', 'hour', 'day', 'week', 'month', 'year'] as const;
type DateUnit = (typeof DATE_UNITS)[number];

const UNIT_MS: Record<Exclude<DateUnit, 'month' | 'year'>, number> = {
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
};

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

interface WallClockParts extends ZonedParts {
  millisecond: number;
}

function parseUnit(value: unknown): DateUnit | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase().replace(/s$/, '');
  return (DATE_UNITS as readonly string[]).includes(normalized) ? (normalized as DateUnit) : null;
}

function toDate(value: unknown): Date | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function zonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const read = (type: string): number => {
    const part = parts.find((entry) => entry.type === type);
    const value = part ? Number.parseInt(part.value, 10) : Number.NaN;
    return Number.isNaN(value) ? 0 : value;
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

function offsetMinutesAt(timeMs: number, timeZone: string): number {
  const parts = zonedParts(new Date(timeMs), timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return Math.round((asUtc - timeMs) / 60_000);
}

function wallClockToDate(parts: WallClockParts, timeZone: string): Date | null {
  const wallMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millisecond,
  );
  if (!Number.isFinite(wallMs)) {
    return null;
  }
  let candidate = wallMs - offsetMinutesAt(wallMs, timeZone) * 60_000;
  for (let step = 0; step < 4; step += 1) {
    const next = wallMs - offsetMinutesAt(candidate, timeZone) * 60_000;
    if (next === candidate) {
      break;
    }
    candidate = next;
  }
  const date = new Date(candidate);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfUnit(parts: ZonedParts, unit: DateUnit): WallClockParts {
  const base: WallClockParts = { ...parts, millisecond: 0 };
  switch (unit) {
    case 'second':
      return base;
    case 'minute':
      return { ...base, second: 0 };
    case 'hour':
      return { ...base, minute: 0, second: 0 };
    case 'day':
      return { ...base, hour: 0, minute: 0, second: 0 };
    case 'week': {
      const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
      const offset = (weekday + 6) % 7;
      const monday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - offset));
      return {
        year: monday.getUTCFullYear(),
        month: monday.getUTCMonth() + 1,
        day: monday.getUTCDate(),
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      };
    }
    case 'month':
      return { ...base, day: 1, hour: 0, minute: 0, second: 0 };
    case 'year':
      return { ...base, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  }
}

function endOfUnit(parts: ZonedParts, unit: DateUnit): WallClockParts | null {
  const base: WallClockParts = { ...parts, millisecond: 999 };
  switch (unit) {
    case 'second':
      return base;
    case 'minute':
      return { ...base, second: 59 };
    case 'hour':
      return { ...base, minute: 59, second: 59 };
    case 'day':
      return { ...base, hour: 23, minute: 59, second: 59 };
    case 'week': {
      const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
      const offset = (weekday + 6) % 7;
      const nextMonday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - offset + 7));
      return {
        year: nextMonday.getUTCFullYear(),
        month: nextMonday.getUTCMonth() + 1,
        day: nextMonday.getUTCDate(),
        hour: 0,
        minute: 0,
        second: 0,
        millisecond: 0,
      };
    }
    case 'month': {
      const lastDay = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();
      return { ...base, day: lastDay, hour: 23, minute: 59, second: 59 };
    }
    case 'year':
      return { ...base, month: 12, day: 31, hour: 23, minute: 59, second: 59 };
  }
}

function timeZoneOf(args: readonly unknown[], index: number): string | null {
  const raw = args[index];
  if (raw === undefined || raw === null) {
    return 'UTC';
  }
  return isValidTimeZone(raw) ? raw : null;
}

function boundary(args: readonly unknown[], edge: 'start' | 'end'): string | null {
  const date = toDate(args[0]);
  const unit = parseUnit(args[1]);
  const timeZone = timeZoneOf(args, 2);
  if (date === null || unit === null || timeZone === null) {
    return null;
  }
  const parts = zonedParts(date, timeZone);
  if (edge === 'start') {
    return wallClockToDate(startOfUnit(parts, unit), timeZone)?.toISOString() ?? null;
  }
  const end = endOfUnit(parts, unit);
  if (end === null) {
    return null;
  }
  if (unit === 'week') {
    const nextBoundary = wallClockToDate(end, timeZone);
    if (nextBoundary === null) {
      return null;
    }
    return new Date(nextBoundary.getTime() - 1).toISOString();
  }
  return wallClockToDate(end, timeZone)?.toISOString() ?? null;
}

export const now: ExprFn = (_args, context) => new Date(context?.nowMs ?? Date.now()).toISOString();

export const dateAdd: ExprFn = (args) => {
  const date = toDate(args[0]);
  const amount = toNumber(args[1]);
  const unit = parseUnit(args[2]);
  if (date === null || amount === null || unit === null) {
    return null;
  }
  if ((unit === 'month' || unit === 'year') && !Number.isInteger(amount)) {
    return null;
  }
  const next = new Date(date.getTime());
  if (unit === 'month') {
    next.setUTCMonth(next.getUTCMonth() + amount);
  } else if (unit === 'year') {
    next.setUTCFullYear(next.getUTCFullYear() + amount);
  } else {
    next.setTime(next.getTime() + amount * UNIT_MS[unit]);
  }
  return Number.isFinite(next.getTime()) ? next.toISOString() : null;
};

export const startOf: ExprFn = (args) => boundary(args, 'start');
export const endOf: ExprFn = (args) => boundary(args, 'end');
