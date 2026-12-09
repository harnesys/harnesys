export const PAGE_ENVELOPE_RESERVE_CHARS = 2048;
const MIN_PAGE_BUDGET_CHARS = 1024;

export interface BudgetedPageOpts {
  offset: number;
  limit: number;
  budget: number;
}

export interface BudgetedPage<T> {
  rows: T[];
  count: number;
  total: number;
  offset: number;
  nextOffset?: number;
}

export function buildBudgetedPage<T>(
  matched: readonly T[],
  opts: BudgetedPageOpts,
  rowChars: (row: T) => number = (row) => JSON.stringify(row).length,
): BudgetedPage<T> {
  const total = matched.length;
  const offset = Math.min(Math.max(Math.trunc(opts.offset), 0), total);
  const budget = Math.max(opts.budget - PAGE_ENVELOPE_RESERVE_CHARS, MIN_PAGE_BUDGET_CHARS);
  const rows: T[] = [];
  let used = 0;
  for (const row of matched.slice(offset, offset + Math.max(Math.trunc(opts.limit), 0))) {
    const size = rowChars(row);
    if (rows.length > 0 && used + size > budget) {
      break;
    }
    used += size;
    rows.push(row);
  }
  const nextOffset = offset + rows.length;
  return {
    rows,
    count: rows.length,
    total,
    offset,
    ...(nextOffset < total ? { nextOffset } : {}),
  };
}
