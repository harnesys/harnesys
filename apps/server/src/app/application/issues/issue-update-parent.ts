import {
  IssueNotFoundException,
  IssueParentCycleException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';

export async function validatedParentId(
  issues: IssueRepositoryPort,
  orgId: string,
  issueId: string,
  parentId: string,
): Promise<string> {
  if (parentId === issueId) {
    throw new IssueParentCycleException();
  }
  if (!(await issues.findById(orgId, parentId))) {
    throw new IssueNotFoundException(parentId);
  }
  let current: string | null = parentId;
  const visited = new Set<string>();
  while (current !== null && !visited.has(current)) {
    if (current === issueId) {
      throw new IssueParentCycleException();
    }
    visited.add(current);
    current = (await issues.findById(orgId, current))?.parentIssueId ?? null;
  }
  return parentId;
}
