import { describe, expect, test } from 'bun:test';
import {
  computeVariableVirtualWindow,
  computeVirtualWindow,
  indexAtOffset,
  prefixSums,
  virtualListMoveIndex,
} from './virtual-window';

describe('fixed-height virtual window', () => {
  test('handles empty and unmeasured lists', () => {
    expect(
      computeVirtualWindow({ scrollTop: 0, viewportHeight: 400, itemCount: 0, itemHeight: 40 }),
    ).toEqual({ startIndex: 0, endIndex: 0, totalHeight: 0, offsetTop: 0 });
    const unmeasured = computeVirtualWindow({
      scrollTop: 0,
      viewportHeight: 0,
      itemCount: 100,
      itemHeight: 40,
      overscan: 2,
    });
    expect(unmeasured).toEqual({
      startIndex: 0,
      endIndex: 2,
      totalHeight: 4000,
      offsetTop: 0,
    });
  });

  test('computes visible range with overscan and clamps edges', () => {
    const middle = computeVirtualWindow({
      scrollTop: 200,
      viewportHeight: 100,
      itemCount: 100,
      itemHeight: 40,
      overscan: 2,
    });
    expect(middle.startIndex).toBe(3);
    expect(middle.endIndex).toBe(10);
    expect(middle.offsetTop).toBe(120);
    expect(middle.totalHeight).toBe(4000);
    const start = computeVirtualWindow({
      scrollTop: -50,
      viewportHeight: 80,
      itemCount: 10,
      itemHeight: 40,
      overscan: 1,
    });
    expect(start).toEqual({
      startIndex: 0,
      endIndex: 3,
      totalHeight: 400,
      offsetTop: 0,
    });
    const end = computeVirtualWindow({
      scrollTop: 10_000,
      viewportHeight: 80,
      itemCount: 10,
      itemHeight: 40,
      overscan: 4,
    });
    expect(end.startIndex).toBe(10);
    expect(end.endIndex).toBe(10);
    expect(end.offsetTop).toBe(400);
    expect(
      computeVirtualWindow({
        scrollTop: 0,
        viewportHeight: 80,
        itemCount: 10,
        itemHeight: 0,
      }).totalHeight,
    ).toBe(10);
  });
});

describe('variable-height virtual window', () => {
  test('prefix sums and binary search', () => {
    const sums = prefixSums([20, 30, 50]);
    expect(sums).toEqual([0, 20, 50, 100]);
    expect(prefixSums([])).toEqual([0]);
    expect(indexAtOffset(sums, 0, 3)).toBe(0);
    expect(indexAtOffset(sums, 19, 3)).toBe(0);
    expect(indexAtOffset(sums, 20, 3)).toBe(1);
    expect(indexAtOffset(sums, 99, 3)).toBe(2);
    expect(indexAtOffset(sums, 100, 3)).toBe(3);
    expect(indexAtOffset(sums, 0, 0)).toBe(0);
  });

  test('computes ranges over variable rows', () => {
    const heights = [20, 20, 20, 20, 20, 20, 20, 20, 20, 20];
    const result = computeVariableVirtualWindow({
      scrollTop: 40,
      viewportHeight: 60,
      itemHeights: heights,
      overscan: 1,
    });
    expect(result).toEqual({
      startIndex: 1,
      endIndex: 6,
      totalHeight: 200,
      offsetTop: 20,
    });
    expect(
      computeVariableVirtualWindow({ scrollTop: 0, viewportHeight: 100, itemHeights: [] }),
    ).toEqual({ startIndex: 0, endIndex: 0, totalHeight: 0, offsetTop: 0 });
    const mixed = computeVariableVirtualWindow({
      scrollTop: 105,
      viewportHeight: 20,
      itemHeights: [100, 10, 10, 10],
      overscan: 0,
    });
    expect(mixed.startIndex).toBe(1);
    expect(mixed.endIndex).toBe(4);
    expect(mixed.offsetTop).toBe(100);
    const boundary = computeVariableVirtualWindow({
      scrollTop: 100,
      viewportHeight: 10,
      itemHeights: [100, 10, 10, 10],
      overscan: 0,
    });
    expect(boundary.startIndex).toBe(1);
    expect(boundary.endIndex).toBe(2);
  });
});

describe('virtual list keyboard movement', () => {
  test('moves, clamps and pages', () => {
    expect(virtualListMoveIndex(-1, 'next', 10, 3)).toBe(0);
    expect(virtualListMoveIndex(0, 'next', 10, 3)).toBe(1);
    expect(virtualListMoveIndex(0, 'prev', 10, 3)).toBe(0);
    expect(virtualListMoveIndex(9, 'next', 10, 3)).toBe(9);
    expect(virtualListMoveIndex(5, 'first', 10, 3)).toBe(0);
    expect(virtualListMoveIndex(5, 'last', 10, 3)).toBe(9);
    expect(virtualListMoveIndex(5, 'page-next', 10, 3)).toBe(8);
    expect(virtualListMoveIndex(5, 'page-next', 10, 30)).toBe(9);
    expect(virtualListMoveIndex(5, 'page-prev', 10, 3)).toBe(2);
    expect(virtualListMoveIndex(5, 'prev', 0, 3)).toBe(-1);
    expect(virtualListMoveIndex(50, 'next', 10, 0)).toBe(9);
  });
});
