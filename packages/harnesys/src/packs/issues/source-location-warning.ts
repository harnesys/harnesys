import type { IssueSourceSummary } from '../../ports/issue-tracker.ts';

export function sourceLocationWarning(
  sources: IssueSourceSummary[],
  issueIds: string[],
): string | undefined {
  const repositories = sources.filter((source) => !source.isWorkspace);
  if (repositories.length === 0 || issueIds.length === 0) {
    return undefined;
  }
  const listing = repositories.map((source) => `${source.id} (${source.name})`).join(', ');
  const subject =
    issueIds.length === 1
      ? `Card ${issueIds[0]} has no sourceId`
      : `Cards ${issueIds.join(', ')} have no sourceId`;
  return `${subject}, so every run starts in the organization Workspace instead of a connected repository. Connected repositories: ${listing}. Set sourceId (issue_update) so executors open the right one.`;
}
