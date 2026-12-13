import type { AssignmentReason, AssignmentTarget } from '@harnesys/contracts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssuePatch, IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { ExplicitAssignment, ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { AssignmentService } from './assignment.service.ts';
import { statusCategoryOf } from './issue-status-guards.ts';

export async function resolveExplicitAssignment(input: {
  assignments: AssignmentService;
  orgId: string;
  issue: IssueRecord;
  target: AssignmentTarget | null | undefined;
}): Promise<ExplicitAssignment | null> {
  if (input.target === undefined || input.target === null) {
    return null;
  }
  const actor = await input.assignments.resolveTargetActor(input.orgId, input.issue, input.target);
  return {
    target: input.target,
    actorId: actor.id,
    actorKind: actor.kind,
    agentId: actor.kind === 'agent' ? actor.refId : null,
  };
}

export function assignmentTargetOf(
  explicitTarget: AssignmentTarget | null | undefined,
  resolved: ResolvedFire,
): AssignmentTarget | null | undefined {
  if (explicitTarget === null) {
    return null;
  }
  if (resolved.assignment !== null) {
    return resolved.assignment.target;
  }
  if (resolved.unassign) {
    return null;
  }
  return undefined;
}

export interface IssueHandoffMark {
  executions: IssueExecutionPort;
  executionId: string;
}

export interface PersistIssueStatusInput {
  orgId: string;
  issue: IssueRecord;
  finalStatusKey: string;
  assignmentTarget: AssignmentTarget | null | undefined;
  assignmentReason: AssignmentReason;
  assignmentRuleId: string | null;
  assignmentNote: string | null;
  labelIds: string[];
  now: string;
  byActorId: string | null;
  patch?: IssuePatch;
  handoff?: IssueHandoffMark;
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  assignments: AssignmentService;
  transactions: OrgTransactionPort;
}

export async function persistIssueStatus(input: PersistIssueStatusInput): Promise<IssueRecord> {
  const category = await statusCategoryOf(
    input.boards,
    input.orgId,
    input.issue.boardId,
    input.finalStatusKey,
  );
  const patch: IssuePatch = {
    ...input.patch,
    statusKey: input.finalStatusKey,
    labels: input.labelIds,
    closedAt:
      category === 'finished' || category === 'cancelled'
        ? (input.issue.closedAt ?? input.now)
        : null,
    updatedAt: input.now,
  };
  return await input.transactions.runInTransaction(
    input.orgId,
    async () => {
      if (input.handoff !== undefined) {
        await input.handoff.executions.setState(
          input.orgId,
          input.handoff.executionId,
          'handoff',
          input.now,
        );
      }
      const updated = await input.issues.update(input.orgId, input.issue.id, patch);
      return await applyAssignment(input, updated);
    },
    'issue status move',
  );
}

async function applyAssignment(
  input: PersistIssueStatusInput,
  updated: IssueRecord,
): Promise<IssueRecord> {
  if (input.assignmentTarget === undefined) {
    return updated;
  }
  if (input.assignmentTarget === null) {
    const unassigned = await input.assignments.unassign({
      orgId: input.orgId,
      issueId: updated.id,
      byActorId: input.byActorId,
      reason: input.assignmentReason,
      note: input.assignmentNote,
    });
    return unassigned.issue;
  }
  const assigned = await input.assignments.assign({
    orgId: input.orgId,
    issueId: updated.id,
    target: input.assignmentTarget,
    byActorId: input.byActorId,
    reason: input.assignmentReason,
    ruleId: input.assignmentRuleId,
    note: input.assignmentNote,
  });
  return assigned.issue;
}
