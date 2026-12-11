import type { Source } from '@harnesys/contracts';
import type { IssueSourceSummary } from '../../ports/issue-tracker.ts';

export function issueSourceSummaryOf(
  source: Source,
  host: string | null = null,
): IssueSourceSummary {
  const local = source.pathKind === 'local';
  return {
    name: source.name,
    path: local ? source.path : null,
    pathKind: source.pathKind,
    defaultBranch: source.vcs?.defaultBranch ?? null,
    isDefault: source.isDefault,
    host,
    hostUnavailable: host === null,
  };
}
