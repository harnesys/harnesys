import { parseOptionalLimit } from '@/shared/lib/limit-input';

export type ColumnRunCapParse = { ok: true; value: number | null } | { ok: false };
export type BoardRunCapParse = { ok: true; value: number } | { ok: false };

/** Board-default `maxRunsPerStatus`: positive integer; blank is not allowed. */
export function parseBoardRunCap(raw: string): BoardRunCapParse {
  const value = parseOptionalLimit(raw);
  return typeof value === 'number' ? { ok: true, value } : { ok: false };
}

/** Per-column `maxRunsPerStatus`: blank (null) falls back to the board default. */
export function parseColumnRunCap(raw: string): ColumnRunCapParse {
  const value = parseOptionalLimit(raw);
  return value === undefined ? { ok: false } : { ok: true, value };
}
