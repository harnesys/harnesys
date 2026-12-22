const CRON_FIELD_BOUNDS = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
] as const;

function parseCronNumber(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

function isValidCronBase(base: string, min: number, max: number): boolean {
  if (base === '*') {
    return true;
  }
  const range = base.split('-');
  if (range.length === 1) {
    return parseCronNumber(base, min, max) !== null;
  }
  if (range.length !== 2) {
    return false;
  }
  const from = parseCronNumber(range[0] ?? '', min, max);
  const to = parseCronNumber(range[1] ?? '', min, max);
  return from !== null && to !== null && from <= to;
}

function isValidCronPart(part: string, min: number, max: number): boolean {
  if (part.length === 0) {
    return false;
  }
  const segments = part.split('/');
  if (segments.length > 2) {
    return false;
  }
  const base = segments[0] ?? '';
  const stepText = segments[1];
  if (stepText !== undefined) {
    if (parseCronNumber(stepText, 1, max - min + 1) === null) {
      return false;
    }
  }
  return isValidCronBase(base, min, max);
}

/** Validates one field of a 5-field cron expression by field index. */
export function isValidCronField(field: string, fieldIndex: number): boolean {
  const bounds = CRON_FIELD_BOUNDS[fieldIndex];
  if (bounds === undefined) {
    return false;
  }
  return field.split(',').every((part) => isValidCronPart(part, bounds[0], bounds[1]));
}
