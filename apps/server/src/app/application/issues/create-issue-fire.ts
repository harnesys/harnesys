import type { AssignmentTarget } from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { fireIssueRules, type IssueFireResult, type IssueRuleFireDeps } from './issue-rule-fire.ts';

export function fireCreatedIssueRules(
  deps: IssueRuleFireDeps,
  input: {
    orgId: string;
    issue: IssueRecord;
    board: IssueBoardRecord;
    assignmentTarget: AssignmentTarget | null | undefined;
    byActorId: string | null;
  },
): Promise<IssueFireResult> {
  const { orgId, issue, board, assignmentTarget, byActorId } = input;
  const explicitAssignment =
    assignmentTarget !== undefined &&
    assignmentTarget !== null &&
    issue.assigneeActorId !== null &&
    issue.assignee !== null
      ? { target: assignmentTarget, actorId: issue.assigneeActorId }
      : null;
  return fireIssueRules(deps, { orgId, issue, board, explicitAssignment, byActorId });
}
