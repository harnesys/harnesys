import { issueMatchesSearch } from 'harnesys';
import type {
  IssueBoardWindowPage,
  IssueBoardWindowQuery,
  IssueInsert,
  IssuePatch,
  IssueRecord,
} from './issue.ts';

export interface IssueListFilter {
  boardId?: string;
  statusKey?: string;
  includeArchived?: boolean;
  assigneeActorId?: string;
  assigneeKind?: 'user' | 'agent' | 'none';
  query?: string;
}

export abstract class IssueRepositoryPort {
  abstract listByOrg(orgId: string): Promise<IssueRecord[]>;
  async listByBoard(orgId: string, boardId: string): Promise<IssueRecord[]> {
    return (await this.listByOrg(orgId)).filter((issue) => issue.boardId === boardId);
  }
  async listByIds(orgId: string, ids: readonly string[]): Promise<IssueRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    const idSet = new Set(ids);
    return (await this.listByOrg(orgId)).filter((issue) => idSet.has(issue.id));
  }
  async listFiltered(orgId: string, filter: IssueListFilter): Promise<IssueRecord[]> {
    return (await this.listByOrg(orgId))
      .filter((issue) => (filter.includeArchived ? true : issue.archivedAt === null))
      .filter((issue) => (filter.boardId !== undefined ? issue.boardId === filter.boardId : true))
      .filter((issue) =>
        filter.statusKey !== undefined ? issue.statusKey === filter.statusKey : true,
      )
      .filter((issue) =>
        filter.assigneeActorId !== undefined
          ? issue.assigneeActorId === filter.assigneeActorId
          : true,
      )
      .filter((issue) => {
        if (filter.assigneeKind === undefined) {
          return true;
        }
        if (filter.assigneeKind === 'none') {
          return issue.assignee === null;
        }
        return issue.assignee?.kind === filter.assigneeKind;
      })
      .filter((issue) => issueMatchesSearch(issue, filter.query));
  }
  abstract listByBoardWindow(
    orgId: string,
    input: IssueBoardWindowQuery,
  ): Promise<IssueBoardWindowPage>;
  abstract findById(orgId: string, id: string): Promise<IssueRecord | undefined>;
  abstract findByBoardAndClientKey(
    orgId: string,
    boardId: string,
    clientKey: string,
  ): Promise<IssueRecord | undefined>;
  abstract listChildren(orgId: string, parentIssueId: string): Promise<IssueRecord[]>;
  abstract insert(rec: IssueInsert): Promise<IssueRecord>;
  abstract update(orgId: string, id: string, patch: IssuePatch): Promise<IssueRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
  abstract clearLabelFromAll(orgId: string, labelId: string): Promise<void>;
}
