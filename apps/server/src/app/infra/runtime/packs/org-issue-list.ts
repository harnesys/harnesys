import type { IssueListFilter, IssueRecord } from 'harnesys';

const LIST_LIMIT_DEFAULT = 50;
const LIST_LIMIT_MAX = 200;

export function filterIssueList(items: IssueRecord[], filter?: IssueListFilter): IssueRecord[] {
  const limit = Math.min(filter?.limit ?? LIST_LIMIT_DEFAULT, LIST_LIMIT_MAX);
  return items
    .filter((issue) => (filter?.statusKey ? issue.statusKey === filter.statusKey : true))
    .filter((issue) =>
      filter?.assigneeActorId ? issue.assigneeActorId === filter.assigneeActorId : true,
    )
    .filter((issue) => (filter?.assigneeKind ? issue.assigneeKind === filter.assigneeKind : true))
    .filter((issue) =>
      filter?.assigneeAgentId ? issue.assigneeAgentId === filter.assigneeAgentId : true,
    )
    .filter((issue) => (filter?.labelId ? issue.labels.includes(filter.labelId) : true))
    .filter((issue) => (filter?.priority ? issue.priority === filter.priority : true))
    .filter((issue) => (filter?.type ? issue.type === filter.type : true))
    .filter((issue) => (filter?.includeArchived ? true : issue.archivedAt === null))
    .slice(0, limit);
}
