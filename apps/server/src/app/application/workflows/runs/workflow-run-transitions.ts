import type { WorkflowRunError, WorkflowSpec } from '@harnesys/contracts';
import {
  mapRunOutcome,
  stopReasonForErrorCode,
  validateWorkflowOutputs,
} from 'harnesys';
import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import type { WorkflowBudgetAskService } from './workflow-budget-ask.service.ts';
import type { GraphResult } from './workflow-graph.types.ts';
import type { WorkflowRunSettlementService } from './workflow-run-settlement.service.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface WorkflowRunTransitionsDeps {
  settlement: WorkflowRunSettlementService;
  budgetAsk: WorkflowBudgetAskService;
  canceller: WorkflowRunCanceller;
}

export class WorkflowRunTransitions {
  constructor(private readonly deps: WorkflowRunTransitionsDeps) {}

  async handleGraphResult(input: {
    session: WorkflowExecutionSession;
    spec: WorkflowSpec;
    result: GraphResult;
    lease: { owner: string; epoch: number };
  }): Promise<void> {
    const { session, spec, result, lease } = input;
    const orgId = session.run.orgId;
    const runId = session.run.id;
    if (result.kind === 'ok') {
      const validation = validateWorkflowOutputs(spec, result.output);
      if (!validation.ok) {
        await this.deps.settlement.settle({
          orgId,
          runId,
          status: 'failed',
          outcome: 'failed',
          stopReason: 'step-error',
          error: {
            code: 'internal_error',
            message: `workflow outputs do not match outputs schema: ${validation.errors
              .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
              .join('; ')}`,
            details: { errors: validation.errors },
          },
          outputs: result.output,
          lease,
        });
        return;
      }
      await this.deps.settlement.settle({
        orgId,
        runId,
        status: 'completed',
        outcome: 'completed',
        stopReason: null,
        error: null,
        outputs: result.output,
        verdict: verdictOf(result.output),
        lease,
      });
      return;
    }
    if (result.kind === 'blocked') {
      await this.deps.budgetAsk.handleBlocked(session, result, lease);
      return;
    }
    if (result.kind === 'failed') {
      if (result.cancelRun === true) {
        await this.deps.settlement.settle({
          orgId,
          runId,
          status: 'cancelled',
          outcome: 'cancelled',
          stopReason: 'step-error',
          error: result.error,
          lease,
        });
        return;
      }
      const stopReason = result.stopReason ?? stopReasonForErrorCode(result.error.code);
      const mapped = mapRunOutcome({ error: result.error, stopReason });
      await this.deps.settlement.settle({
        orgId,
        runId,
        status: mapped.status,
        outcome: mapped.outcome,
        stopReason,
        error: result.error,
        lease,
      });
      return;
    }
    if (result.kind === 'cancelled') {
      await this.deps.settlement.settle({
        orgId,
        runId,
        status: 'cancelled',
        outcome: 'cancelled',
        stopReason: 'user-cancel',
        error: result.error ?? { code: 'cancelled', message: 'workflow run cancelled' },
        lease,
      });
      return;
    }
    if (result.kind === 'indeterminate') {
      await this.deps.settlement.settle({
        orgId,
        runId,
        status: 'failed',
        outcome: 'failed',
        stopReason: 'step-error',
        error: result.error,
        lease,
      });
      return;
    }
    await this.refreshAfterPending(session, lease);
  }

  async refreshAfterPending(
    session: WorkflowExecutionSession,
    _lease: { owner: string; epoch: number },
  ): Promise<void> {
    if (session.run.status === 'paused') {
      return;
    }
    const steps = session.allSteps();
    if (session.run.stopReason === 'user-stop') {
      const hasActiveStep = steps.some((step) => step.status === 'running');
      if (hasActiveStep) {
        await session.updateRun({ status: 'running', waitingReason: 'soft-stop' });
        session.emitRun('updated');
      } else {
        await this.deps.canceller.cancelRun({
          orgId: session.run.orgId,
          runId: session.run.id,
          stopReason: 'user-stop',
          reason: 'workflow run soft-stopped',
        });
      }
      return;
    }
    const hasWaitingCapacity = steps.some((step) => step.status === 'waiting_capacity');
    const hasWaiting = steps.some((step) => step.status === 'waiting');
    const desired: import('../../../domain/workflow/run/workflow-run.ts').WorkflowRunRecord['status'] =
      hasWaitingCapacity ? 'waiting_capacity' : hasWaiting ? 'waiting' : 'running';
    const needsUpdate =
      session.run.status !== desired ||
      (desired === 'running' && session.run.waitingReason !== null);
    if (!needsUpdate) {
      return;
    }
    await session.updateRun({
      status: desired,
      ...(desired === 'running' ? { waitingReason: null } : {}),
    });
    if (desired === 'waiting_capacity' && session.run.waitingReason === null) {
      await session.updateRun({ waitingReason: 'waiting_capacity' });
    }
    session.emitRun('updated');
  }
}

export async function hasRunningAttempts(session: WorkflowExecutionSession): Promise<boolean> {
  for (const step of session.allSteps()) {
    if (
      step.status !== 'running' &&
      step.status !== 'waiting' &&
      step.status !== 'waiting_capacity' &&
      step.status !== 'queued'
    ) {
      continue;
    }
    const attempts = await session.listAttempts(step);
    if (attempts.some((attempt) => attempt.status === 'running')) {
      return true;
    }
  }
  return false;
}

function verdictOf(output: unknown): string | null {
  if (
    output !== null &&
    typeof output === 'object' &&
    !Array.isArray(output) &&
    typeof (output as { verdict?: unknown }).verdict === 'string'
  ) {
    return (output as { verdict: string }).verdict;
  }
  return null;
}

export type { WorkflowRunError };
