import type { IssueDependencyType } from '@harnesys/contracts';
import { createsBlocksCycle } from '../../domain/issue/dependency-cycle.ts';
import {
  IssueDependencyCycleException,
  IssueNotFoundException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

export interface IssueDependencyEntry {
  dependsOnIssueId: string;
  type?: IssueDependencyType;
}

export async function insertIssueDependencies(
  issues: IssueRepositoryPort,
  dependencies: IssueDependencyRepositoryPort,
  orgId: string,
  issue: IssueRecord,
  entries: readonly IssueDependencyEntry[],
): Promise<void> {
  for (const dep of entries) {
    if (dep.dependsOnIssueId === issue.id) {
      throw new IssueValidationException('issue cannot depend on itself');
    }
    const target = await issues.findById(orgId, dep.dependsOnIssueId);
    if (!target) {
      throw new IssueNotFoundException(dep.dependsOnIssueId);
    }
    const type = dep.type ?? 'blocks';
    if (
      type === 'blocks' &&
      createsBlocksCycle(await dependencies.listAll(orgId), issue.id, target.id)
    ) {
      throw new IssueDependencyCycleException();
    }
    await dependencies.insert({
      orgId,
      issueId: issue.id,
      dependsOnIssueId: target.id,
      type,
      createdAt: new Date().toISOString(),
    });
  }
}
