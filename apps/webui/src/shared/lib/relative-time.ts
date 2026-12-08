const LOCALE = 'en-US';

const RELATIVE_UNITS: Array<{ unit: Intl.RelativeTimeFormatUnit; ms: number }> = [
  { unit: 'day', ms: 86_400_000 },
  { unit: 'hour', ms: 3_600_000 },
  { unit: 'minute', ms: 60_000 },
  { unit: 'second', ms: 1_000 },
];

const DAY_MS = 86_400_000;

/** Short human timestamp: minutes/hours/days ago, plain date beyond a month. */
export function relativeTimeText(value: string | number, now = Date.now()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  const difference = date.getTime() - now;
  const magnitude = Math.abs(difference);
  if (magnitude >= 30 * DAY_MS) {
    return date.toLocaleDateString(LOCALE);
  }
  const chosen = RELATIVE_UNITS.find((entry) => magnitude >= entry.ms);
  if (chosen === undefined) {
    return 'just now';
  }
  return new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' }).format(
    Math.round(difference / chosen.ms),
    chosen.unit,
  );
}
