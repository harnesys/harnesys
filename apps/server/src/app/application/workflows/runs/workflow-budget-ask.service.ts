import type { HumanNode } from '@harnesys/contracts';
import { computeStepInputHash, mapRunOutcome } from 'harnesys';
import type { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type {
  WorkflowAttemptRecord,
  WorkflowHumanTaskRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowHumanTaskService } from '../human/workflow-human-task.service.ts';
import {
  approveBudgetAsk,
  askBlockedCode,
  askTaskIdOf,
  denyBudgetAsk,
  expireBudgetAsk,
  isFailedAskStep,
  pendingAskStepOf,
  settleFailedAsk,
} from './workflow-budget-ask.outcomes.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';
import type { RunBlockedOutcome } from './workflow-node-context.ts';
import type { WorkflowRunSettlementService } from './workflow-run-settlement.service.ts';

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
    const askStep = pendingAskStepOf(session);
    if (askStep === undefined) {
      return 'continue';
    }
    if (isFailedAskStep(askStep)) {
      await settleFailedAsk(session, askStep, lease, this.deps.settlement);
      return 'settled';
    }
    const attempts = await session.listAttempts(askStep);
    const attempt = attempts[attempts.length - 1];
    const taskId = askTaskIdOf(attempt);
    if (taskId === null || attempt === undefined) {
      return 'pending';
    }
    const task = await this.deps.humanTasks.findById(taskId);
    if (task === undefined) {
      return 'pending';
    }
    return await this.resolveBudgetTask(session, askStep, attempt, task, lease);
  }

  private async resolveBudgetTask(
    session: WorkflowExecutionSession,
    askStep: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
    task: WorkflowHumanTaskRecord,
    lease: { owner: string; epoch: number },
  ): Promise<'continue' | 'pending' | 'settled'> {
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
      const nowIso = session.nowIso();
      const approved = task.response?.kind === 'approval' && task.response.decision === 'approved';
      if (!approved) {
        await denyBudgetAsk({
          session,
          askStep,
          attempt,
          task,
          nowIso,
          lease,
          settlement: this.deps.settlement,
        });
        return 'settled';
      }
      await approveBudgetAsk(session, askStep, attempt, task, nowIso);
      return 'continue';
    }
    await expireBudgetAsk({
      session,
      askStep,
      attempt,
      task,
      lease,
      settlement: this.deps.settlement,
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
