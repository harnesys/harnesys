import type { IssueDependencyInsert, IssueDependencyRecord } from './issue.ts';

export abstract class IssueDependencyRepositoryPort {
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueDependencyRecord[]>;
  async listByIssues(orgId: string, issueIds: readonly string[]): Promise<IssueDependencyRecord[]> {
    if (issueIds.length === 0) {
      return [];
    }
    const idSet = new Set(issueIds);
    return (await this.listAll(orgId)).filter((row) => idSet.has(row.issueId));
  }
  abstract listDependents(orgId: string, issueId: string): Promise<IssueDependencyRecord[]>;
  abstract listAll(orgId: string): Promise<IssueDependencyRecord[]>;
  abstract insert(rec: IssueDependencyInsert): Promise<IssueDependencyRecord>;
  abstract delete(orgId: string, issueId: string, dependsOnIssueId: string): Promise<void>;
}
