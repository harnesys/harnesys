export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  totalHeight: number;
  offsetTop: number;
}

export interface VirtualWindowInput {
  scrollTop: number;
  viewportHeight: number;
  itemCount: number;
  itemHeight: number;
  overscan?: number;
}

export interface VariableVirtualWindowInput {
  scrollTop: number;
  viewportHeight: number;
  itemHeights: readonly number[];
  overscan?: number;
}

export function computeVirtualWindow(input: VirtualWindowInput): VirtualWindow {
  const itemHeight = Math.max(1, input.itemHeight);
  const overscan = Math.max(0, Math.floor(input.overscan ?? 4));
  if (input.itemCount <= 0) {
    return { startIndex: 0, endIndex: 0, totalHeight: 0, offsetTop: 0 };
  }
  const scrollTop = Math.max(0, input.scrollTop);
  const viewportHeight = Math.max(0, input.viewportHeight);
  const firstVisible = Math.floor(scrollTop / itemHeight);
  const visibleCount = Math.ceil(viewportHeight / itemHeight);
  const startIndex = Math.min(input.itemCount, Math.max(0, firstVisible - overscan));
  const endIndex = Math.min(
    input.itemCount,
    Math.max(startIndex, firstVisible + visibleCount + overscan),
  );
  return {
    startIndex,
    endIndex,
    totalHeight: input.itemCount * itemHeight,
    offsetTop: startIndex * itemHeight,
  };
}

export function prefixSums(heights: readonly number[]): number[] {
  const sums = new Array<number>(heights.length + 1);
  sums[0] = 0;
  for (let index = 0; index < heights.length; index += 1) {
    sums[index + 1] = (sums[index] ?? 0) + Math.max(0, heights[index] ?? 0);
  }
  return sums;
}

/** First index whose end offset exceeds `y`; returns itemCount when past the end. */
export function indexAtOffset(sums: readonly number[], y: number, itemCount: number): number {
  if (itemCount <= 0) {
    return 0;
  }
  let low = 0;
  let high = itemCount;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const end = sums[mid + 1] ?? 0;
    if (end > y) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}

/** Number of items whose top offset is strictly before `y` (exclusive end for a viewport). */
export function itemsStartingBeforeOffset(
  sums: readonly number[],
  y: number,
  itemCount: number,
): number {
  if (itemCount <= 0) {
    return 0;
  }
  let low = 0;
  let high = itemCount;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const top = sums[mid] ?? 0;
    if (top >= y) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}

export function computeVariableVirtualWindow(input: VariableVirtualWindowInput): VirtualWindow {
  const overscan = Math.max(0, Math.floor(input.overscan ?? 4));
  const itemCount = input.itemHeights.length;
  if (itemCount === 0) {
    return { startIndex: 0, endIndex: 0, totalHeight: 0, offsetTop: 0 };
  }
  const sums = prefixSums(input.itemHeights);
  const totalHeight = sums[itemCount] ?? 0;
  const scrollTop = Math.max(0, Math.min(input.scrollTop, totalHeight));
  const viewportBottom = scrollTop + Math.max(0, input.viewportHeight);
  const firstVisible = indexAtOffset(sums, scrollTop, itemCount);
  const endExclusive = itemsStartingBeforeOffset(sums, viewportBottom, itemCount);
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(itemCount, endExclusive + overscan);
  return {
    startIndex,
    endIndex,
    totalHeight,
    offsetTop: sums[startIndex] ?? 0,
  };
}

export type VirtualListKeyAction = 'next' | 'prev' | 'first' | 'last' | 'page-next' | 'page-prev';

export function virtualListMoveIndex(
  current: number,
  action: VirtualListKeyAction,
  itemCount: number,
  pageSize: number,
): number {
  if (itemCount <= 0) {
    return -1;
  }
  const maxIndex = itemCount - 1;
  const page = Math.max(1, Math.floor(pageSize));
  if (current < 0) {
    return action === 'last' ? maxIndex : 0;
  }
  const base = Math.min(current, maxIndex);
  switch (action) {
    case 'next':
      return Math.min(maxIndex, base + 1);
    case 'prev':
      return Math.max(0, base - 1);
    case 'first':
      return 0;
    case 'last':
      return maxIndex;
    case 'page-next':
      return Math.min(maxIndex, base + page);
    case 'page-prev':
      return Math.max(0, base - page);
  }
}
