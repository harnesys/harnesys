import type { IssueListFilter, IssueRecord } from 'harnesys';
import { issueMatchesSearch, sortIssueRecords } from 'harnesys';

export function filterRelayIssueList(
  items: IssueRecord[],
  filter?: IssueListFilter,
): IssueRecord[] {
  const matched = items
    .filter((issue) => (filter?.includeArchived ? true : issue.archivedAt === null))
    .filter((issue) => (filter?.statusKey ? issue.statusKey === filter.statusKey : true))
    .filter((issue) => (filter?.labelId ? issue.labels.includes(filter.labelId) : true))
    .filter((issue) => (filter?.priority ? issue.priority === filter.priority : true))
    .filter((issue) => (filter?.type ? issue.type === filter.type : true))
    .filter((issue) => issueMatchesSearch(issue, filter?.query));
  return sortIssueRecords(matched, filter?.sort, filter?.dir);
}
