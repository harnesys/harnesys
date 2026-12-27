export type DailyBudgetParseResult =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

export function parseDailyBudgetInput(raw: string): DailyBudgetParseResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: true, value: null };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) {
    return { ok: false, error: 'Enter a USD amount of 0 or more, or leave the field blank' };
  }
  return { ok: true, value };
}

export function dailyBudgetText(saved: number | null | undefined): string {
  return saved === null || saved === undefined ? '' : String(saved);
}
