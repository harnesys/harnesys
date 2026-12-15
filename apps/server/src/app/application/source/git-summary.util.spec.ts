import { expect, test } from 'bun:test';
import { type GitSourceSummary, mergeSummaryResults } from './git-summary.util.ts';

test('mergeSummaryResults keeps healthy entries around a broken one', () => {
  const input: GitSourceSummary[] = [
    {
      sourceId: 's1',
      isGit: true,
      branch: 'main',
    },
    { sourceId: 's2', isGit: false, skipped: 'git-error' },
    { sourceId: 's3', isGit: false, skipped: 'not-materialized' },
  ];
  expect(mergeSummaryResults(input)).toEqual(input);
});

test('mergeSummaryResults dedupes by sourceId keeping last and drops nullish', () => {
  const failed: GitSourceSummary = { sourceId: 's1', isGit: false, skipped: 'git-error' };
  const fixed: GitSourceSummary = { sourceId: 's1', isGit: true, branch: 'dev' };
  const input = [failed, undefined, fixed, null];
  const merged = mergeSummaryResults(input);
  expect(merged).toHaveLength(1);
  expect(merged[0]?.isGit).toBe(true);
});
