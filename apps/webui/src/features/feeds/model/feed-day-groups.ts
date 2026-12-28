import type { FeedEntry } from '@harnesys/contracts';
import { browserTimeZone, dayKeyInTimeZone } from '@/shared/lib/time-zone';

export interface EntryDayGroup {
  key: string;
  label: string;
  entries: FeedEntry[];
}

function previousDayKey(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return previous.toISOString().slice(0, 10);
}

interface DayLabelContext {
  todayKey: string;
  yesterdayKey: string;
  timeZone: string;
}

function dayLabel(date: Date, valid: boolean, key: string, context: DayLabelContext): string {
  if (!valid) {
    return 'Unknown date';
  }
  if (key === context.todayKey) {
    return 'Today';
  }
  if (key === context.yesterdayKey) {
    return 'Yesterday';
  }
  return date.toLocaleDateString(undefined, {
    timeZone: context.timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function groupEntriesByDay(
  entries: readonly FeedEntry[],
  timeZone: string = browserTimeZone(),
  now: Date = new Date(),
): EntryDayGroup[] {
  const todayKey = dayKeyInTimeZone(timeZone, now);
  const labelContext: DayLabelContext = {
    todayKey,
    yesterdayKey: previousDayKey(todayKey),
    timeZone,
  };
  const groups: EntryDayGroup[] = [];
  for (const entry of entries) {
    const date = new Date(entry.occurredAt);
    const valid = !Number.isNaN(date.getTime());
    const key = valid ? dayKeyInTimeZone(timeZone, date) : 'unknown';
    let group = groups.find((candidate) => candidate.key === key);
    if (!group) {
      group = {
        key,
        label: dayLabel(date, valid, key, labelContext),
        entries: [],
      };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}
