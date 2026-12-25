import type { FeedEntry } from '@harnesys/contracts';

export interface EntryDayGroup {
  key: string;
  label: string;
  entries: FeedEntry[];
}

function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function dayLabel(
  date: Date,
  valid: boolean,
  key: string,
  todayKey: string,
  yesterdayKey: string,
): string {
  if (!valid) {
    return 'Unknown date';
  }
  if (key === todayKey) {
    return 'Today';
  }
  if (key === yesterdayKey) {
    return 'Yesterday';
  }
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function groupEntriesByDay(entries: readonly FeedEntry[]): EntryDayGroup[] {
  const now = new Date();
  const todayKey = localDayKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = localDayKey(yesterday);
  const groups: EntryDayGroup[] = [];
  for (const entry of entries) {
    const date = new Date(entry.occurredAt);
    const valid = !Number.isNaN(date.getTime());
    const key = valid ? localDayKey(date) : 'unknown';
    let group = groups.find((candidate) => candidate.key === key);
    if (!group) {
      group = {
        key,
        label: dayLabel(date, valid, key, todayKey, yesterdayKey),
        entries: [],
      };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}
