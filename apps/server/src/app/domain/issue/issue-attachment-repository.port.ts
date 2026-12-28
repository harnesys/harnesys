import type { IssueAttachmentRecord } from './issue.ts';

export interface IssueAttachmentCount {
  issueId: string;
  count: number;
}

export abstract class IssueAttachmentRepositoryPort {
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueAttachmentRecord[]>;
  abstract countsByIssue(orgId: string): Promise<IssueAttachmentCount[]>;
  async countsByIssues(
    orgId: string,
    issueIds: readonly string[],
  ): Promise<IssueAttachmentCount[]> {
    if (issueIds.length === 0) {
      return [];
    }
    const idSet = new Set(issueIds);
    return (await this.countsByIssue(orgId)).filter((row) => idSet.has(row.issueId));
  }
  abstract findById(
    orgId: string,
    issueId: string,
    attachmentId: string,
  ): Promise<IssueAttachmentRecord | undefined>;
  abstract insert(rec: IssueAttachmentRecord): Promise<IssueAttachmentRecord>;
  abstract delete(orgId: string, issueId: string, attachmentId: string): Promise<void>;
  abstract deleteByIssue(orgId: string, issueId: string): Promise<void>;
}
