import type { IssueCommentInsert, IssueCommentRecord } from './issue.ts';

export interface IssueCommentCount {
  issueId: string;
  count: number;
}

export abstract class IssueCommentRepositoryPort {
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueCommentRecord[]>;
  abstract countsByIssue(orgId: string): Promise<IssueCommentCount[]>;
  async countsByIssues(orgId: string, issueIds: readonly string[]): Promise<IssueCommentCount[]> {
    if (issueIds.length === 0) {
      return [];
    }
    const idSet = new Set(issueIds);
    return (await this.countsByIssue(orgId)).filter((row) => idSet.has(row.issueId));
  }
  abstract insert(rec: IssueCommentInsert): Promise<IssueCommentRecord>;
  abstract deleteByIssue(orgId: string, issueId: string): Promise<void>;
}
