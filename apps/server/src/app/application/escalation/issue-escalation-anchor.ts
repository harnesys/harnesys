import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

export async function issueEscalationAnchorAt(input: {
  orgId: string;
  issue: IssueRecord;
  dependencies: readonly IssueDependencyRecord[];
  issues: Pick<IssueRepositoryPort, 'findById'>;
}): Promise<string | null> {
  const enteredAt = input.issue.statusEnteredAt ?? null;
  if (enteredAt === null) {
    return null;
  }
  let anchorAt = enteredAt;
  for (const dependency of input.dependencies) {
    if (dependency.issueId !== input.issue.id || dependency.type !== 'blocks') {
      continue;
    }
    const blocker = await input.issues.findById(input.orgId, dependency.dependsOnIssueId);
    const closedAt = blocker?.closedAt ?? blocker?.archivedAt ?? null;
    if (closedAt !== null && closedAt > anchorAt) {
      anchorAt = closedAt;
    }
  }
  return anchorAt;
}
