import type { IssueSourceSummary } from '../../ports/issue-tracker.ts';

export function sourceLocationWarning(
  sources: IssueSourceSummary[],
  issueIds: string[],
): string | undefined {
  const repositories = sources.filter((source) => !source.isDefault);
  if (repositories.length === 0 || issueIds.length === 0) {
    return undefined;
  }
  const listing = repositories
    .map((source) =>
      source.path === null
        ? `${source.name} (no path on this host)`
        : `${source.name} (${source.path})`,
    )
    .join(', ');
  const subject =
    issueIds.length === 1
      ? 'Card has no sourcePath'
      : `Cards (${issueIds.length}) have no sourcePath`;
  return `${subject}, so every run starts in the organization default source instead of a connected repository. Connected repositories: ${listing}. Set sourcePath (issue_update) so executors open the right one.`;
}
