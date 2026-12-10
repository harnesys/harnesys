import type { IssueBlockerRef, IssueFireSuppression } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import { hasOpenBlockersAsync, issueClosedChecker } from './issue-rule-support.ts';

export interface OpenBlockerRefsPorts {
  issues: IssueRepositoryPort;
  dependencies: IssueDependencyRepositoryPort;
  boards: IssueBoardRepositoryPort;
}

const FIRE_SUPPRESSION_MESSAGE =
  'no agent was fired: open blockers suppress agent firing (an explicit assignee included); the status change itself was applied';

export async function openBlockerRefs(input: {
  orgId: string;
  issueId: string;
  ports: OpenBlockerRefsPorts;
}): Promise<IssueBlockerRef[]> {
  const isClosed = issueClosedChecker({
    orgId: input.orgId,
    issues: input.ports.issues,
    boards: input.ports.boards,
  });
  const dependencies = await input.ports.dependencies.listAll(input.orgId);
  const refs: IssueBlockerRef[] = [];
  for (const dependency of dependencies) {
    if (
      !(await hasOpenBlockersAsync([dependency], input.issueId, isClosed)) ||
      refs.some((ref) => ref.id === dependency.dependsOnIssueId)
    ) {
      continue;
    }
    const blocker = await input.ports.issues.findById(input.orgId, dependency.dependsOnIssueId);
    if (blocker !== undefined) {
      refs.push({ id: blocker.id, title: blocker.title });
    }
  }
  return refs;
}

export function fireSuppressionForBlockers(input: {
  blockers: IssueBlockerRef[];
  resolved: ResolvedFire;
  board: IssueBoardRecord;
}): IssueFireSuppression | null {
  const landedCategory = input.board.statuses.find(
    (status) => status.key === input.resolved.finalStatusKey,
  )?.category;
  if (!input.resolved.fireBlockedByBlockers || landedCategory !== 'started') {
    return null;
  }
  return { blockers: input.blockers, message: FIRE_SUPPRESSION_MESSAGE };
}
