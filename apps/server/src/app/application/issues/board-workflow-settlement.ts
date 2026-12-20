import type { WorkflowOutcome, WorkflowRunStatus } from '@harnesys/contracts';
import type { IssueWorkflowRunSettle } from '../../domain/issue/issue-workflow-run.ts';
import type { WorkflowBoardRunState } from '../../domain/issue/workflow-board.port.ts';

const WAITING_STATUSES: ReadonlySet<WorkflowRunStatus> = new Set([
  'queued',
  'running',
  'waiting',
  'waiting_capacity',
  'paused',
]);

export function isTerminalWorkflowRunStatus(status: WorkflowRunStatus): boolean {
  return !WAITING_STATUSES.has(status);
}

export function outcomeOfWorkflowStatus(status: WorkflowRunStatus): WorkflowOutcome | null {
  switch (status) {
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    case 'timeout':
      return 'timeout';
    default:
      return null;
  }
}

export function extractWorkflowVerdict(result: unknown): string | null {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    return null;
  }
  const verdict = (result as { verdict?: unknown }).verdict;
  return typeof verdict === 'string' && verdict.length > 0 ? verdict : null;
}

export function resolveWorkflowSettlement(input: {
  status: WorkflowRunStatus;
  outcome?: WorkflowOutcome | null;
  verdict?: string | null;
  result?: unknown;
  error?: string | null;
  declaredVerdicts: readonly string[];
}): {
  outcome: WorkflowOutcome;
  verdict: string | null;
  result: unknown;
  error: string | null;
} {
  const baseOutcome =
    input.outcome ?? outcomeOfWorkflowStatus(input.status) ?? (input.status === 'failed' ? 'failed' : 'failed');
  const rawVerdict =
    input.verdict !== undefined && input.verdict !== null
      ? input.verdict
      : extractWorkflowVerdict(input.result);
  const verdict = typeof rawVerdict === 'string' && rawVerdict.length > 0 ? rawVerdict : null;
  let outcome = baseOutcome;
  let error = input.error ?? null;
  if (
    input.declaredVerdicts.length > 0 &&
    outcome === 'completed' &&
    (verdict === null || !input.declaredVerdicts.includes(verdict))
  ) {
    outcome = 'failed';
    error =
      verdict === null
        ? `workflow finished without a declared verdict; expected one of ${input.declaredVerdicts.join(', ')}`
        : `workflow returned verdict "${verdict}", which is not one of ${input.declaredVerdicts.join(', ')}`;
  }
  return {
    outcome,
    verdict,
    result: input.result === undefined ? null : input.result,
    error,
  };
}

export function settlePatchFromState(
  state: Pick<WorkflowBoardRunState, 'status' | 'outcome' | 'verdict' | 'result' | 'error'>,
  declaredVerdicts: readonly string[],
  now: string,
): IssueWorkflowRunSettle {
  const settled = resolveWorkflowSettlement({
    status: state.status,
    outcome: state.outcome,
    verdict: state.verdict,
    result: state.result,
    error: state.error,
    declaredVerdicts,
  });
  return {
    ...settled,
    settledAt: now,
    updatedAt: now,
  };
}

export function workflowCancelledSettlePatch(
  reason: string,
  now: string,
): IssueWorkflowRunSettle {
  return {
    outcome: 'cancelled',
    verdict: null,
    result: null,
    error: `workflow cancelled: ${reason}`,
    settledAt: now,
    updatedAt: now,
  };
}

export function workflowFailedSettlePatch(
  reason: string,
  now: string,
): IssueWorkflowRunSettle {
  return {
    outcome: 'failed',
    verdict: null,
    result: null,
    error: reason,
    settledAt: now,
    updatedAt: now,
  };
}

export function boardWorkflowCommentBody(run: {
  step: string;
  outcome: string | null;
  verdict: string | null;
  error: string | null;
  workflowName: string | null;
}): string {
  const outcome = run.outcome ?? 'failed';
  const name = run.workflowName === null ? '' : ` (${run.workflowName})`;
  const verdict = run.verdict === null ? '' : ` · ${run.verdict}`;
  const error = run.error === null ? '' : ` — ${run.error}`;
  return `Workflow step \`${run.step}\`${name}: ${outcome}${verdict}${error}`;
}
