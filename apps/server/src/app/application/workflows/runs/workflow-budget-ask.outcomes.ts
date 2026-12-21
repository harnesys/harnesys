import type { WorkflowErrorCode, WorkflowRunError } from '@harnesys/contracts';
import type {
  WorkflowAttemptRecord,
  WorkflowHumanTaskRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { budgetFieldForCode } from './workflow-budget.policy.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { WorkflowRunSettlementService } from './workflow-run-settlement.service.ts';

const BUDGET_ASK_PREFIX = 'workflow_budget_ask_';

export function pendingAskStepOf(
  session: WorkflowExecutionSession,
): WorkflowStepRecord | undefined {
  return session
    .allSteps()
    .find((step) => step.nodeId.startsWith(BUDGET_ASK_PREFIX) && step.status !== 'ok');
}

export function isFailedAskStep(step: WorkflowStepRecord): boolean {
  return step.status === 'failed' || step.status === 'cancelled' || step.status === 'indeterminate';
}

export function askTaskIdOf(attempt: WorkflowAttemptRecord | undefined): string | null {
  return attempt?.humanTaskId ?? null;
}

function askErrorOf(step: WorkflowStepRecord): WorkflowRunError {
  return (
    step.error ?? {
      code: 'policy_denied',
      message: 'workflow budget ask step failed',
    }
  );
}

export function askBlockedCode(step: WorkflowStepRecord): WorkflowErrorCode | undefined {
  if (
    step.input !== null &&
    typeof step.input === 'object' &&
    typeof (step.input as { code?: unknown }).code === 'string'
  ) {
    return (step.input as { code: WorkflowErrorCode }).code;
  }
  return undefined;
}

export async function settleFailedAsk(
  session: WorkflowExecutionSession,
  askStep: WorkflowStepRecord,
  lease: { owner: string; epoch: number },
  settlement: WorkflowRunSettlementService,
): Promise<void> {
  const error = askErrorOf(askStep);
  const cancelled = askStep.status === 'cancelled';
  await settlement.settle({
    orgId: session.run.orgId,
    runId: session.run.id,
    status: cancelled ? 'cancelled' : 'failed',
    outcome: cancelled ? 'cancelled' : 'failed',
    stopReason: error.code === 'policy_denied' ? 'policy-denied' : 'step-error',
    error,
    lease,
  });
}

export async function denyBudgetAsk(input: {
  session: WorkflowExecutionSession;
  askStep: WorkflowStepRecord;
  attempt: WorkflowAttemptRecord;
  task: WorkflowHumanTaskRecord;
  nowIso: string;
  lease: { owner: string; epoch: number };
  settlement: WorkflowRunSettlementService;
}): Promise<void> {
  const { session, askStep, attempt, task, nowIso, lease, settlement } = input;
  const error: WorkflowRunError = {
    code: 'policy_denied',
    message: 'workflow budget extension was denied',
    nodeId: askStep.nodeId,
    pathKey: askStep.pathKey,
  };
  await session.updateAttempt(askStep, attempt.attempt, {
    status: 'ok',
    error: null,
    settledAt: nowIso,
    durationMs: Math.max(0, session.nowMs() - Date.parse(attempt.startedAt)),
  });
  await session.updateStep(askStep.pathKey, {
    status: 'failed',
    error,
    output: task.response,
    settledAt: nowIso,
  });
  await session.record('attempt.succeeded', {
    pathKey: askStep.pathKey,
    attempt: attempt.attempt,
  });
  await session.record('step.failed', {
    pathKey: askStep.pathKey,
    nodeId: askStep.nodeId,
    error,
    handle: 'fail',
  });
  await settlement.settle({
    orgId: session.run.orgId,
    runId: session.run.id,
    status: 'failed',
    outcome: 'failed',
    stopReason: 'policy-denied',
    error,
    lease,
  });
}

export async function approveBudgetAsk(
  session: WorkflowExecutionSession,
  askStep: WorkflowStepRecord,
  attempt: WorkflowAttemptRecord,
  task: WorkflowHumanTaskRecord,
  nowIso: string,
): Promise<void> {
  await session.updateAttempt(askStep, attempt.attempt, {
    status: 'ok',
    error: null,
    settledAt: nowIso,
    durationMs: Math.max(0, session.nowMs() - Date.parse(attempt.startedAt)),
  });
  await session.updateStep(askStep.pathKey, {
    status: 'ok',
    output: task.response,
    error: null,
    settledAt: nowIso,
  });
  await session.record('attempt.succeeded', {
    pathKey: askStep.pathKey,
    attempt: attempt.attempt,
  });
  await session.record('step.succeeded', { pathKey: askStep.pathKey, nodeId: askStep.nodeId });
  const code = askBlockedCode(askStep);
  const field = code === undefined ? null : budgetFieldForCode(code);
  if (field !== null && session.run.budget !== undefined) {
    const budget = { ...session.run.budget };
    delete (budget as Record<string, unknown>)[field];
    await session.updateRun({ budget, waitingReason: null, status: 'queued' });
  } else {
    await session.updateRun({ waitingReason: null, status: 'queued' });
  }
  session.emitRun('updated');
}

export async function expireBudgetAsk(input: {
  session: WorkflowExecutionSession;
  askStep: WorkflowStepRecord;
  attempt: WorkflowAttemptRecord;
  task: WorkflowHumanTaskRecord;
  lease: { owner: string; epoch: number };
  settlement: WorkflowRunSettlementService;
}): Promise<void> {
  const { session, askStep, attempt, task, lease, settlement } = input;
  const error: WorkflowRunError = {
    code: 'human_timeout',
    message: `workflow budget ask ${task.status} before an answer was provided`,
    nodeId: askStep.nodeId,
    pathKey: askStep.pathKey,
    details: { taskId: task.id, taskStatus: task.status },
  };
  const nowIso = session.nowIso();
  await session.updateAttempt(askStep, attempt.attempt, {
    status: 'cancelled',
    error,
    settledAt: nowIso,
    durationMs: Math.max(0, session.nowMs() - Date.parse(attempt.startedAt)),
  });
  await session.updateStep(askStep.pathKey, {
    status: 'cancelled',
    error,
    settledAt: nowIso,
  });
  await session.record('step.cancelled', {
    pathKey: askStep.pathKey,
    nodeId: askStep.nodeId,
    error,
  });
  await settlement.settle({
    orgId: session.run.orgId,
    runId: session.run.id,
    status: 'cancelled',
    outcome: 'cancelled',
    stopReason: 'step-error',
    error,
    lease,
  });
}
