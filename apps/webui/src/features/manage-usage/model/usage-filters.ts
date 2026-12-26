import { startOfDayInTimeZone, startOfDayIsoInTimeZone } from '@/shared/lib/time-zone';

export type UsageTimeGroup = 'day' | 'hour' | 'minute';
export type UsageBreakdown =
  | 'agent'
  | 'model'
  | 'purpose'
  | 'kind'
  | 'member'
  | 'thread'
  | 'issue'
  | 'workflow'
  | 'runs';

export const USAGE_GROUP_OPTIONS: { value: UsageTimeGroup; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'hour', label: 'Hour' },
  { value: 'minute', label: 'Minute' },
];

export const USAGE_BREAKDOWN_OPTIONS: { value: UsageBreakdown; label: string }[] = [
  { value: 'agent', label: 'Agents' },
  { value: 'model', label: 'Models' },
  { value: 'purpose', label: 'Purposes' },
  { value: 'kind', label: 'Kinds' },
  { value: 'workflow', label: 'Workflows' },
  { value: 'runs', label: 'Runs' },
  { value: 'thread', label: 'Threads' },
  { value: 'issue', label: 'Issues' },
  { value: 'member', label: 'Members' },
];

export const USAGE_RANGE_PRESETS = [1, 7, 30, 90] as const;
export type UsageRangePreset = (typeof USAGE_RANGE_PRESETS)[number];

const DAY_MS = 86_400_000;

export function usageRangeFromPreset(
  preset: UsageRangePreset,
  timeZone: string,
  now: Date = new Date(),
): { from: string; to: string } {
  if (preset === 1) {
    return { from: new Date(now.getTime() - DAY_MS).toISOString(), to: now.toISOString() };
  }
  const anchor = new Date(now.getTime() - (preset - 1) * DAY_MS);
  return { from: startOfDayInTimeZone(timeZone, anchor), to: now.toISOString() };
}

export function usageRangeFromDays(
  timeZone: string,
  fromDay: string,
  toDay: string,
): { from: string; to: string } | null {
  const from = startOfDayIsoInTimeZone(timeZone, fromDay);
  const toStart = startOfDayIsoInTimeZone(timeZone, toDay);
  if (from === null || toStart === null || Date.parse(from) > Date.parse(toStart)) {
    return null;
  }
  return { from, to: new Date(Date.parse(toStart) - 1).toISOString() };
}

export function daysInRange(fromDay: string, toDay: string): number {
  const from = Date.parse(`${fromDay}T00:00:00.000Z`);
  const to = Date.parse(`${toDay}T00:00:00.000Z`);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) {
    return 1;
  }
  return Math.round((to - from) / DAY_MS) + 1;
}

export function groupAllowedForPreset(group: UsageTimeGroup, preset: number): boolean {
  if (group === 'minute') {
    return preset === 1;
  }
  if (group === 'hour') {
    return preset <= 7;
  }
  return true;
}

export function coarsestGroupForPreset(preset: number): UsageTimeGroup {
  if (preset === 1) {
    return 'minute';
  }
  if (preset <= 7) {
    return 'hour';
  }
  return 'day';
}

export function groupAllowedForDays(group: UsageTimeGroup, days: number): boolean {
  if (group === 'minute') {
    return days <= 1;
  }
  if (group === 'hour') {
    return days <= 7;
  }
  return true;
}

export function coarsestGroupForDays(days: number): UsageTimeGroup {
  if (days <= 1) {
    return 'minute';
  }
  if (days <= 7) {
    return 'hour';
  }
  return 'day';
}
