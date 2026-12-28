import { describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import {
  checkoutGitFileStatusQueryKey,
  checkoutGitStatusQueryKey,
  gitFileStatusQueryKey,
  gitStatusQueryKey,
  invalidateGitQueries,
} from './git';

describe('invalidateGitQueries', () => {
  test('invalidates checkout and menu status queries after git mutations', () => {
    const qc = new QueryClient();
    const keys = [
      gitStatusQueryKey('src-1'),
      gitFileStatusQueryKey('src-1'),
      checkoutGitStatusQueryKey('src-1', 'wt-1'),
      checkoutGitFileStatusQueryKey('src-1', 'wt-1'),
    ];
    for (const key of keys) {
      qc.setQueryData(key, {});
    }
    invalidateGitQueries(qc, 'src-1', { tree: false });
    for (const key of keys) {
      expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });
});
