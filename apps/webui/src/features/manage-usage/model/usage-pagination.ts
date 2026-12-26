export const USAGE_PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 500] as const;
export const USAGE_PAGE_SIZE_DEFAULT = 25;
export const USAGE_SEARCH_DEBOUNCE_MS = 300;

export type UsagePageItem = { kind: 'page'; page: number } | { kind: 'gap'; side: string };

export function usagePageCount(total: number, pageSize: number): number {
  if (total <= 0 || pageSize <= 0) {
    return 1;
  }
  return Math.ceil(total / pageSize);
}

export function usagePageItems(page: number, pageCount: number, windowSize = 2): UsagePageItem[] {
  const visible = new Set<number>([1, pageCount]);
  for (let candidate = page - windowSize; candidate <= page + windowSize; candidate += 1) {
    if (candidate >= 1 && candidate <= pageCount) {
      visible.add(candidate);
    }
  }
  const items: UsagePageItem[] = [];
  let previous = 0;
  for (const value of [...visible].sort((left, right) => left - right)) {
    if (value - previous > 1) {
      items.push({ kind: 'gap', side: `before-${value}` });
    }
    items.push({ kind: 'page', page: value });
    previous = value;
  }
  return items;
}
