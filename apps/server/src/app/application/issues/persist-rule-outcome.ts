import type { AssignmentReason, AssignmentTarget } from '@harnesys/contracts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { AssignmentService } from './assignment.service.ts';
import { persistIssueStatus } from './issue-status-assignment.ts';

export interface PersistRuleOutcomeDeps {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  assignments: AssignmentService;
  transactions: OrgTransactionPort;
}

export interface PersistRuleAssignment {
  target: AssignmentTarget;
  actorId: string;
}

export interface PersistRuleOutcomeInput {
  orgId: string;
  issue: IssueRecord;
  finalStatusKey: string;
  assignment?: PersistRuleAssignment;
  labelIds: string[];
  unassign: boolean;
  byActorId: string | null;
  reason: AssignmentReason;
  ruleId?: string | null;
  blockedReason?: string | null;
}

export async function persistRuleOutcome(
  deps: PersistRuleOutcomeDeps,
  input: PersistRuleOutcomeInput,
): Promise<IssueRecord> {
  return await persistIssueStatus({
    ...deps,
    orgId: input.orgId,
    issue: input.issue,
    finalStatusKey: input.finalStatusKey,
    assignmentTarget: assignmentTargetOf(input),
    assignmentReason: input.reason,
    assignmentRuleId: input.ruleId ?? null,
    assignmentNote: 'board rule',
    labelIds: input.labelIds,
    now: new Date().toISOString(),
    byActorId: input.byActorId,
    ...(input.blockedReason === undefined ? {} : { patch: { blockedReason: input.blockedReason } }),
  });
}

function assignmentTargetOf(input: PersistRuleOutcomeInput): AssignmentTarget | null | undefined {
  if (input.assignment !== undefined) {
    return input.assignment.actorId === input.issue.assigneeActorId
      ? undefined
      : input.assignment.target;
  }
  return input.unassign ? null : undefined;
}
