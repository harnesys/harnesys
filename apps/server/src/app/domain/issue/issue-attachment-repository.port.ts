import type { IssueAttachmentRecord } from './issue.ts';

export interface IssueAttachmentCount {
  issueId: string;
  count: number;
}

export abstract class IssueAttachmentRepositoryPort {
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueAttachmentRecord[]>;
  abstract countsByIssue(orgId: string): Promise<IssueAttachmentCount[]>;
  abstract findById(
    orgId: string,
    issueId: string,
    attachmentId: string,
  ): Promise<IssueAttachmentRecord | undefined>;
  abstract insert(rec: IssueAttachmentRecord): Promise<IssueAttachmentRecord>;
  abstract delete(orgId: string, issueId: string, attachmentId: string): Promise<void>;
  abstract deleteByIssue(orgId: string, issueId: string): Promise<void>;
}
