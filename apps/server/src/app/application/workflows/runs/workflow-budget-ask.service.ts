import type {
  HumanNode,
  WorkflowErrorCode,
  WorkflowRunError,
} from '@harnesys/contracts';
import { computeStepInputHash, mapRunOutcome } from 'harnesys';
import type {
  WorkflowAttemptRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import { budgetFieldForCode } from './workflow-budget.policy.ts';
import type { RunBlockedOutcome } from './workflow-node-context.ts';
import type { WorkflowRunSettlementService } from './workflow-run-settlement.service.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

const BUDGET_ASK_PREFIX = 'workflow_budget_ask_';
const BUDGET_ASK_PATH_ROOT = 'root/human:';

export interface WorkflowBudgetAskDeps {
  humanTasks: WorkflowHumanTaskRepositoryPort;
  humanTaskService: WorkflowHumanTaskService;
  settlement: WorkflowRunSettlementService;
}

export class WorkflowBudgetAskService {
  constructor(private readonly deps: WorkflowBudgetAskDeps) {}

  async handleBlocked(
    session: WorkflowExecutionSession,
    blocked: RunBlockedOutcome,
    lease: { owner: string; epoch: number },
  ): Promise<void> {
    const orgId = session.run.orgId;
    const runId = session.run.id;
    if (blocked.policy === 'ask') {
      await this.createAsk(session, blocked);
      return;
    }
    if (blocked.policy === 'close') {
      await this.deps.settlement.settle({
        orgId,
        runId,
        status: 'cancelled',
        outcome: 'cancelled',
        stopReason: blocked.stopReason,
        error: blocked.error,
        lease,
      });
      return;
    }
    const mapped = mapRunOutcome({ error: blocked.error, stopReason: blocked.stopReason });
    await this.deps.settlement.settle({
      orgId,
      runId,
      status: mapped.status,
      outcome: mapped.outcome,
      stopReason: blocked.stopReason,
      error: blocked.error,
      lease,
    });
  }

  async resolvePendingAsk(
    session: WorkflowExecutionSession,
    lease: { owner: string; epoch: number },
  ): Promise<'continue' | 'pending' | 'settled'> {
    const askStep = session
      .allSteps()
      .find((step) => step.nodeId.startsWith(BUDGET_ASK_PREFIX) && step.status !== 'ok');
    if (askStep === undefined) {
      return 'continue';
    }
    if (
      askStep.status === 'failed' ||
      askStep.status === 'cancelled' ||
      askStep.status === 'indeterminate'
    ) {
      const error = askStep.error ?? {
        code: 'policy_denied' as const,
        message: 'workflow budget ask step failed',
      };
      const cancelled = askStep.status === 'cancelled';
      await this.deps.settlement.settle({
        orgId: session.run.orgId,
        runId: session.run.id,
        status: cancelled ? 'cancelled' : 'failed',
        outcome: cancelled ? 'cancelled' : 'failed',
        stopReason: error.code === 'policy_denied' ? 'policy-denied' : 'step-error',
        error,
        lease,
      });
      return 'settled';
    }
    const attempts = await session.listAttempts(askStep);
    const attempt = attempts[attempts.length - 1];
    if (attempt === undefined || attempt.humanTaskId === null || attempt.humanTaskId === undefined) {
      return 'pending';
    }
    const task = await this.deps.humanTasks.findById(attempt.humanTaskId);
    if (task === undefined) {
      return 'pending';
    }
    if (task.status === 'pending') {
      if (session.run.status !== 'paused') {
        await session.updateRun({
          status: 'waiting',
          waitingReason: `budget-ask:${askBlockedCode(askStep)}`,
        });
      }
      return 'pending';
    }
    if (task.status === 'answered') {
      const approved = task.response?.kind === 'approval' && task.response.decision === 'approved';
      const nowIso = session.nowIso();
      if (!approved) {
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
        await session.record('attempt.succeeded', { pathKey: askStep.pathKey, attempt: attempt.attempt });
        await session.record('step.failed', {
          pathKey: askStep.pathKey,
          nodeId: askStep.nodeId,
          error,
          handle: 'fail',
        });
        await this.deps.settlement.settle({
          orgId: session.run.orgId,
          runId: session.run.id,
          status: 'failed',
          outcome: 'failed',
          stopReason: 'policy-denied',
          error,
          lease,
        });
        return 'settled';
      }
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
      await session.record('attempt.succeeded', { pathKey: askStep.pathKey, attempt: attempt.attempt });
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
      return 'continue';
    }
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
    await this.deps.settlement.settle({
      orgId: session.run.orgId,
      runId: session.run.id,
      status: 'cancelled',
      outcome: 'cancelled',
      stopReason: 'step-error',
      error,
      lease,
    });
    return 'settled';
  }

  private async createAsk(
    session: WorkflowExecutionSession,
    blocked: RunBlockedOutcome,
  ): Promise<void> {
    const nodeId = `${BUDGET_ASK_PREFIX}${blocked.code}`;
    const pathKey = `${BUDGET_ASK_PATH_ROOT}${nodeId}`;
    const nowIso = session.nowIso();
    const input = {
      code: blocked.code,
      message: blocked.message,
      stopReason: blocked.stopReason,
      details: blocked.details,
    };
    const syntheticNode: HumanNode = {
      id: nodeId,
      type: 'human',
      kind: 'approval',
      title: `Workflow budget exhausted (${blocked.code})`,
      prompt: `${blocked.message}\nApprove to lift this budget limit and continue the run, or deny to fail it.`,
      allowAttachments: false,
      onTimeout: 'cancel',
    };
    let step = session.getStep(pathKey);
    if (step === undefined) {
      step = await session.insertStep({
        id: session.newId(),
        runId: session.run.id,
        pathKey,
        nodeId,
        nodeType: 'human',
        status: 'waiting',
        currentAttempt: 1,
        inputHash: computeStepInputHash({ node: syntheticNode, input }),
        input,
        artifactRefs: [],
        error: null,
        startedAt: nowIso,
        settledAt: null,
        pendingIdempotencyKey: null,
      });
      await session.record('step.queued', { pathKey, nodeId, nodeType: 'human' });
      await session.record('step.started', { pathKey, nodeId, nodeType: 'human', attempt: 1 });
    }
    const attempts = await session.listAttempts(step);
    let attempt: WorkflowAttemptRecord | undefined = attempts[attempts.length - 1];
    if (attempt === undefined || attempt.status !== 'running') {
      attempt = await session.insertAttempt({
        id: session.newId(),
        stepId: step.id,
        attempt: (attempt?.attempt ?? 0) + 1,
        status: 'running',
        error: null,
        stallReason: null,
        childRunId: null,
        childThreadId: null,
        childWorkflowRunId: null,
        scriptRunId: null,
        humanTaskId: null,
        idempotencyKey: `wf-budget-ask:${session.run.id}:${blocked.code}`,
        costUsd: 0,
        tokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        startedAt: nowIso,
        settledAt: null,
        durationMs: null,
      });
      await session.record('attempt.started', {
        pathKey,
        attempt: attempt.attempt,
        nodeId,
        nodeType: 'human',
      });
      const task = await this.deps.humanTaskService.createForStep({
        run: session.run,
        step: step as WorkflowStepRecord,
        node: syntheticNode,
      });
      await session.updateAttempt(step, attempt.attempt, { humanTaskId: task.id });
      await session.record('step.waiting', {
        pathKey,
        nodeId,
        kind: 'human',
        humanTaskId: task.id,
        taskKind: task.kind,
      });
    }
    await session.updateRun({ status: 'waiting', waitingReason: `budget-ask:${blocked.code}` });
    session.emitRun('updated');
  }
}

function askBlockedCode(step: WorkflowStepRecord): WorkflowErrorCode | undefined {
  if (
    step.input !== null &&
    typeof step.input === 'object' &&
    typeof (step.input as { code?: unknown }).code === 'string'
  ) {
    return (step.input as { code: WorkflowErrorCode }).code;
  }
  return undefined;
}
