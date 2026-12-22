import { describe, expect, test } from 'bun:test';
import { parseEditBatchDetail } from './tool-output-diff';

describe('parseEditBatchDetail', () => {
  test('renders successful batch edits as diffs and keeps failures', () => {
    const detail = parseEditBatchDetail(
      {
        applied: 1,
        results: [{ path: 'a.txt', replacements: 1 }],
        failed: [{ path: 'b.txt', error: 'not found' }],
      },
      {
        edits: [
          { path: 'a.txt', old_string: 'alpha\nbeta', new_string: 'alpha\nBETA' },
          { path: 'b.txt', old_string: 'x', new_string: 'y' },
        ],
      },
    );
    expect(detail?.items).toHaveLength(1);
    expect(detail?.items[0]?.path).toBe('a.txt');
    expect(detail?.items[0]?.replacements).toBe(1);
    expect(detail?.items[0]?.diff.addedCount).toBe(1);
    expect(detail?.items[0]?.diff.deletedCount).toBe(1);
    expect(detail?.failed).toEqual([{ path: 'b.txt', error: 'not found' }]);
  });

  test('returns undefined for a single edit result', () => {
    expect(parseEditBatchDetail({ path: 'a.txt', diff: '@@ -1 +1 @@' }, { path: 'a.txt' })).toBe(
      undefined,
    );
  });
});
