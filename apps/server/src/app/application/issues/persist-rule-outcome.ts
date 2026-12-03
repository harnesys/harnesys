import type { AssignmentReason, AssignmentTarget } from '@harnesys/contracts';
import type { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { AssignmentService } from './assignment.service.ts';

export interface PersistRuleOutcomeDeps {
  issues: IssueRepositoryPort;
  boards: IssueBoardRepositoryPort;
  assignments: AssignmentService;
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
}

export async function persistRuleOutcome(
  deps: PersistRuleOutcomeDeps,
  input: PersistRuleOutcomeInput,
): Promise<IssueRecord> {
  const { orgId, issue, finalStatusKey, labelIds, unassign } = input;
  const labelsChanged =
    labelIds.length !== issue.labels.length ||
    labelIds.some((labelId) => !issue.labels.includes(labelId));
  const board = await deps.boards.findById(orgId, issue.boardId);
  const category = board?.statuses.find((status) => status.key === finalStatusKey)?.category;
  const now = new Date().toISOString();
  const closedAt =
    category === 'finished' || category === 'cancelled' ? (issue.closedAt ?? now) : null;
  const statusChanged = finalStatusKey !== issue.statusKey || closedAt !== issue.closedAt;
  if (statusChanged || labelsChanged) {
    await deps.issues.update(orgId, issue.id, {
      statusKey: finalStatusKey,
      labels: labelIds,
      closedAt,
      updatedAt: now,
    });
  }
  await applyAssignment(deps, input, unassign);
  return (await deps.issues.findById(orgId, issue.id)) ?? issue;
}

async function applyAssignment(
  deps: PersistRuleOutcomeDeps,
  input: PersistRuleOutcomeInput,
  unassign: boolean,
): Promise<void> {
  if (input.assignment !== undefined) {
    if (input.assignment.actorId === input.issue.assigneeActorId) {
      return;
    }
    await deps.assignments.assign({
      orgId: input.orgId,
      issueId: input.issue.id,
      target: input.assignment.target,
      byActorId: input.byActorId,
      reason: input.reason,
      ruleId: input.ruleId ?? null,
      note: 'board rule',
    });
    return;
  }
  if (!unassign) {
    return;
  }
  await deps.assignments.unassign({
    orgId: input.orgId,
    issueId: input.issue.id,
    byActorId: input.byActorId,
    reason: input.reason,
    note: 'board rule',
  });
}
