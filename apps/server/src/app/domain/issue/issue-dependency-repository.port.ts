import type { IssueDependencyInsert, IssueDependencyRecord } from './issue.ts';

export abstract class IssueDependencyRepositoryPort {
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueDependencyRecord[]>;
  abstract listDependents(orgId: string, issueId: string): Promise<IssueDependencyRecord[]>;
  abstract listAll(orgId: string): Promise<IssueDependencyRecord[]>;
  abstract insert(rec: IssueDependencyInsert): Promise<IssueDependencyRecord>;
  abstract delete(orgId: string, issueId: string, dependsOnIssueId: string): Promise<void>;
}
