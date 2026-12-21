import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import type { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import { isScriptBlockReason } from './board-script-gate-rules.ts';

export function isWorkflowBlockReason(reason: string | null): boolean {
  return (
    reason !== null && (reason.startsWith('workflow gate ') || reason.startsWith('workflow step '))
  );
}

/** Recognises any board gate/step blockedReason written by script or workflow runs. */
export function isGateBlockReason(reason: string | null): boolean {
  return isScriptBlockReason(reason) || isWorkflowBlockReason(reason);
}

export function isStaleWorkflowCancellation(run: {
  outcome: string | null;
  error: string | null;
}): boolean {
  if (run.outcome !== 'cancelled') {
    return false;
  }
  const error = run.error ?? '';
  return (
    error.startsWith('workflow cancelled: card moved from ') ||
    error.startsWith('workflow cancelled: issue archived') ||
    error.startsWith('workflow cancelled: issue deleted')
  );
}

export function workflowGateFailureBlockReason(step: string, outcome: string | null): string {
  return `workflow gate ${step} ${outcome ?? 'failed'} has no matching workflow_settled branch; fix the rule or move the card`;
}

export function pendingWorkflowGateBlockReason(
  workflowRuns: readonly { step: string; phase: string }[],
  statusKey: string,
): string | null {
  const gate = workflowRuns.find((run) => run.phase === 'gate');
  if (gate === undefined) {
    return null;
  }
  return `workflow gate ${gate.step} is waiting to run in ${statusKey}; wait for it to settle before dispatching`;
}

export async function hasActiveWorkflowGateFor(
  runs: IssueWorkflowRunRepositoryPort,
  orgId: string,
  issueId: string,
  statusKey?: string,
): Promise<boolean> {
  const active = await runs.listActive(orgId, issueId);
  return active.some(
    (run) => run.phase === 'gate' && (statusKey === undefined || run.requestedStatus === statusKey),
  );
}

export async function workflowGateBlockReasonFor(
  runs: IssueWorkflowRunRepositoryPort,
  orgId: string,
  issue: IssueRecord,
  options: { allowSettledFailure?: boolean } = {},
): Promise<string | null> {
  if (issue.archivedAt !== null) {
    return null;
  }
  const active = await runs.listActive(orgId, issue.id);
  const running = active.find(
    (run) => run.phase === 'gate' && run.requestedStatus === issue.statusKey,
  );
  if (running !== undefined) {
    return `workflow gate ${running.step} is still running in ${issue.statusKey}; wait for it to settle before dispatching`;
  }
  const enteredAt = issue.statusEnteredAt ?? issue.createdAt;
  const latest = await runs.latestGate(orgId, issue.id, enteredAt, issue.statusKey);
  if (
    latest === undefined ||
    latest.matchedRuleId !== null ||
    isStaleWorkflowCancellation(latest)
  ) {
    return null;
  }
  if (latest.status === 'running') {
    return `workflow gate ${latest.step} is still running in ${issue.statusKey}; wait for it to settle before dispatching`;
  }
  if (latest.handledAt === null) {
    return `workflow gate ${latest.step} ${latest.outcome ?? 'failed'} is awaiting its workflow_settled branch; wait for it to settle before dispatching`;
  }
  if (latest.outcome !== 'completed' && options.allowSettledFailure !== true) {
    return workflowGateFailureBlockReason(latest.step, latest.outcome);
  }
  return null;
}

export interface WorkflowGateService {
  hasActiveGate(orgId: string, issueId: string, statusKey?: string): Promise<boolean>;
  gateBlockReason(
    orgId: string,
    issue: IssueRecord,
    options?: { allowSettledFailure?: boolean },
  ): Promise<string | null>;
}

export async function workflowGateBlockReason(
  workflows: WorkflowGateService | undefined,
  orgId: string,
  issue: IssueRecord,
  options: { allowSettledFailure?: boolean } = {},
): Promise<string | null> {
  if (workflows === undefined) {
    return null;
  }
  return await workflows.gateBlockReason(orgId, issue, options);
}

export function workflowGateOf(run: IssueWorkflowRun): boolean {
  return run.phase === 'gate';
}
