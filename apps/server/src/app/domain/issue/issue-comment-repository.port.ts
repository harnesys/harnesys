import type { IssueCommentInsert, IssueCommentRecord } from './issue.ts';

export interface IssueCommentCount {
  issueId: string;
  count: number;
}

export abstract class IssueCommentRepositoryPort {
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueCommentRecord[]>;
  abstract countsByIssue(orgId: string): Promise<IssueCommentCount[]>;
  abstract insert(rec: IssueCommentInsert): Promise<IssueCommentRecord>;
  abstract deleteByIssue(orgId: string, issueId: string): Promise<void>;
}
