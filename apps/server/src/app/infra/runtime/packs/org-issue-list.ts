import type { IssueListFilter, IssueRecord } from 'harnesys';
import { issueMatchesSearch, sortIssueRecords } from 'harnesys';
import type { ListIssuesRequest } from '../../../application/issues/list-issues.use-case.ts';

export function issueListRequest(orgId: string, filter?: IssueListFilter): ListIssuesRequest {
  return {
    orgId,
    ...(filter?.boardId !== undefined ? { boardId: filter.boardId } : {}),
    ...(filter?.statusKey !== undefined ? { statusKey: filter.statusKey } : {}),
    ...(filter?.assigneeActorId !== undefined ? { assigneeActorId: filter.assigneeActorId } : {}),
    ...(filter?.query !== undefined ? { query: filter.query } : {}),
    ...(filter?.includeArchived === true ? { includeArchived: true } : {}),
  };
}

export function filterIssueList(items: IssueRecord[], filter?: IssueListFilter): IssueRecord[] {
  const matched = items
    .filter((issue) => (filter?.assigneeKind ? issue.assigneeKind === filter.assigneeKind : true))
    .filter((issue) =>
      filter?.assigneeAgentId ? issue.assigneeAgentId === filter.assigneeAgentId : true,
    )
    .filter((issue) => (filter?.labelId ? issue.labels.includes(filter.labelId) : true))
    .filter((issue) => (filter?.priority ? issue.priority === filter.priority : true))
    .filter((issue) => (filter?.type ? issue.type === filter.type : true))
    .filter((issue) => issueMatchesSearch(issue, filter?.query))
    .filter((issue) => (filter?.includeArchived ? true : issue.archivedAt === null));
  return sortIssueRecords(matched, filter?.sort, filter?.dir);
}
