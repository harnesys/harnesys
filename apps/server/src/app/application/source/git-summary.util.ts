import type { GitSourceSummary } from '@harnesys/studio-shared';

export type { GitSourceSummary };

export function mergeSummaryResults(
  results: readonly (GitSourceSummary | null | undefined)[],
): GitSourceSummary[] {
  const byId = new Map<string, GitSourceSummary>();
  for (const item of results) {
    if (!item) {
      continue;
    }
    byId.set(item.sourceId, item);
  }
  return [...byId.values()];
}
