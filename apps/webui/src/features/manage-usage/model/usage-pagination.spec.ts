import { describe, expect, test } from 'bun:test';
import { usagePageCount, usagePageItems } from './usage-pagination';

describe('usage pagination', () => {
  test('counts pages and keeps the first and last pages visible', () => {
    expect(usagePageCount(0, 25)).toBe(1);
    expect(usagePageCount(131, 25)).toBe(6);
    expect(usagePageItems(3, 10)).toEqual([
      { kind: 'page', page: 1 },
      { kind: 'page', page: 2 },
      { kind: 'page', page: 3 },
      { kind: 'page', page: 4 },
      { kind: 'page', page: 5 },
      { kind: 'gap', side: 'before-10' },
      { kind: 'page', page: 10 },
    ]);
  });
});
