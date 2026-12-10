import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { DispatchDecision } from '../../domain/issue/dispatch-decision.ts';
import {
  blockingFailures,
  type GuardFailure,
  joinGuardReasons,
  skipFailures,
} from '../../domain/issue/guard.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { isActiveIssueExecutionState } from '../../domain/issue/issue-execution.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import {
  clearReconcileBlock,
  clearReconcileState,
  type ReconcileStatePorts,
  recordGuardBlock,
  recordGuardSkip,
} from './reconcile-issue-state.ts';

export interface DesiredDispatch {
  agentId: string;
  actorId: string;
  ruleId: string | null;
  executionProfileId: string | null;
  ownerUserId: string | null;
}

export type IssueOccupancy =
  | { kind: 'legacy' }
  | { kind: 'running' }
  | { kind: 'settled'; agentId: string }
  | { kind: 'awaiting-first-run' };

export function resolveOccupancy(input: {
  issue: IssueRecord;
  activeExecution: IssueExecution | null;
  executions: IssueExecution[];
}): IssueOccupancy {
  const anchor = input.issue.statusEnteredAt;
  if (anchor === undefined || anchor === null) {
    return { kind: 'legacy' };
  }
  if (input.activeExecution !== null && isActiveIssueExecutionState(input.activeExecution.state)) {
    return { kind: 'running' };
  }
  const anchorMs = Date.parse(anchor);
  let settled: IssueExecution | null = null;
  for (const execution of input.executions) {
    if (
      execution.requestedStatus !== input.issue.statusKey ||
      execution.outcome == null ||
      execution.settledAt == null ||
      Date.parse(execution.settledAt) < anchorMs
    ) {
      continue;
    }
    if (settled === null || Date.parse(execution.settledAt) > Date.parse(settled.settledAt ?? '')) {
      settled = execution;
    }
  }
  if (settled === null) {
    return { kind: 'awaiting-first-run' };
  }
  return { kind: 'settled', agentId: settled.agentId };
}

export async function applyOccupancyDecision(args: {
  state: ReconcileStatePorts;
  orgId: string;
  issue: IssueRecord;
  desired: DesiredDispatch | null;
  guards: GuardFailure[];
  occupancy: IssueOccupancy;
  now: string;
  dispatch: (target: DesiredDispatch) => Promise<void>;
}): Promise<void> {
  const { state, orgId, issue, desired, guards, occupancy, now } = args;
  const blocking = blockingFailures(guards);
  if (blocking.length > 0 && desired !== null) {
    await recordGuardBlock(
      { ports: state, orgId, issue, agentId: desired.agentId, ruleId: desired.ruleId, now },
      joinGuardReasons(blocking),
    );
    return;
  }
  if (occupancy.kind === 'running') {
    await clearReconcileState(state, orgId, issue, now);
    return;
  }
  if (occupancy.kind === 'settled') {
    if (desired === null || desired.agentId === occupancy.agentId) {
      await clearReconcileState(state, orgId, issue, now);
      return;
    }
    await args.dispatch(desired);
    return;
  }
  if (desired === null) {
    await clearReconcileState(state, orgId, issue, now);
    return;
  }
  if (issue.retryAt !== null && Date.parse(issue.retryAt) > Date.parse(now)) {
    await clearReconcileBlock(state, orgId, issue, now);
    return;
  }
  if (skipFailures(guards).length > 0) {
    await recordGuardSkip({
      ports: state,
      orgId,
      issue,
      agentId: desired.agentId,
      ruleId: desired.ruleId,
      now,
    });
    return;
  }
  await args.dispatch(desired);
}

export async function applyLegacyDecision(
  state: ReconcileStatePorts,
  ctx: { orgId: string; issue: IssueRecord; desired: DesiredDispatch | null; now: string },
  decision: DispatchDecision,
  dispatch: (target: DesiredDispatch) => Promise<void>,
): Promise<void> {
  const { orgId, issue, desired, now } = ctx;
  if (decision.kind === 'dispatch' && desired !== null) {
    await dispatch(desired);
    return;
  }
  if (decision.kind === 'blocked' && desired !== null) {
    await recordGuardBlock(
      { ports: state, orgId, issue, agentId: desired.agentId, ruleId: desired.ruleId, now },
      decision.reason,
    );
    return;
  }
  if (decision.kind === 'suppressed' && desired !== null) {
    await recordGuardSkip({
      ports: state,
      orgId,
      issue,
      agentId: desired.agentId,
      ruleId: desired.ruleId,
      now,
    });
    return;
  }
  if (decision.kind === 'wait') {
    await clearReconcileBlock(state, orgId, issue, now);
    return;
  }
  if (decision.kind === 'running' || decision.kind === 'idle' || decision.kind === 'done') {
    await clearReconcileState(state, orgId, issue, now);
  }
}

export async function currentDispatchable(
  ports: { issues: IssueRepositoryPort; boards: IssueBoardRepositoryPort },
  orgId: string,
  issue: IssueRecord,
  target: DesiredDispatch,
): Promise<{ issue: IssueRecord; board: IssueBoardRecord } | null> {
  const fresh = await ports.issues.findById(orgId, issue.id);
  if (!fresh || fresh.statusKey !== issue.statusKey || fresh.boardId !== issue.boardId) {
    return null;
  }
  if (fresh.assignee?.kind === 'user') {
    return null;
  }
  if (fresh.assigneeActorId !== null && fresh.assigneeActorId !== target.actorId) {
    return null;
  }
  const board = await ports.boards.findById(orgId, fresh.boardId);
  if (!board || board.status === 'archived') {
    return null;
  }
  const category = board.statuses.find((status) => status.key === fresh.statusKey)?.category;
  return category === 'started' ? { issue: fresh, board } : null;
}
