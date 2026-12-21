import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { WorkflowStopReason } from '@harnesys/contracts';
import { WorkflowAgentStepPort } from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import { WorkflowRunNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import type {
  WorkflowAttemptRecord,
  WorkflowRunRecord,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowScriptExecutorPort } from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowWaitEventPort } from '../../../domain/workflow/run/workflow-wait-event.port.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';
import { WorkflowRunSettlementService } from '../runs/workflow-run-settlement.service.ts';

@Injectable()
export class WorkflowRunCanceller {
  private readonly logger: Logger;

  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly humanTasks: WorkflowHumanTaskRepositoryPort,
    private readonly agentSteps: WorkflowAgentStepPort,
    private readonly scripts: WorkflowScriptExecutorPort,
    private readonly waitEvents: WorkflowWaitEventPort,
    private readonly events: WorkflowEventLogService,
    private readonly settlement: WorkflowRunSettlementService,
    private readonly clock: WorkflowClockPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-canceller');
  }

  async cancelRun(input: {
    orgId: string;
    runId: string;
    stopReason: Extract<WorkflowStopReason, 'user-stop' | 'user-cancel' | 'parent-cancelled'>;
    reason?: string;
  }): Promise<WorkflowRunRecord> {
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    if (
      run.status === 'completed' ||
      run.status === 'failed' ||
      run.status === 'cancelled' ||
      run.status === 'timeout'
    ) {
      return run;
    }
    await this.cancelRunSteps(run, input.reason ?? input.stopReason);
    await this.cancelPendingHumanTasks(run, input.reason ?? input.stopReason);
    return await this.settlement.settle({
      orgId: run.orgId,
      runId: run.id,
      status: 'cancelled',
      outcome: 'cancelled',
      stopReason: input.stopReason,
      error: {
        code: 'cancelled',
        message: input.reason ?? `workflow run ${input.stopReason}`,
      },
    });
  }

  /** Cancels side effects of active attempts on one step without changing its status. */
  async cancelStepAttempts(
    run: WorkflowRunRecord,
    step: WorkflowStepRecord,
    reason: string,
  ): Promise<void> {
    const attempts = await this.steps.listAttempts(step.id, run.orgId);
    for (const attempt of attempts) {
      if (attempt.status !== 'running') {
        continue;
      }
      await this.cancelAttemptSideEffect(run, step, attempt, reason);
      await this.settleCancelledAttempt(run.orgId, step, attempt);
    }
  }

  private async cancelRunSteps(run: WorkflowRunRecord, reason: string): Promise<void> {
    const now = new Date(this.clock.nowMs()).toISOString();
    const steps = await this.steps.listByRun(run.id, run.orgId);
    for (const step of steps) {
      if (
        step.status === 'ok' ||
        step.status === 'failed' ||
        step.status === 'skipped' ||
        step.status === 'cancelled' ||
        step.status === 'indeterminate'
      ) {
        continue;
      }
      const attempts = await this.steps.listAttempts(step.id, run.orgId);
      for (const attempt of attempts) {
        if (attempt.status !== 'running') {
          continue;
        }
        await this.cancelAttemptSideEffect(run, step, attempt, reason);
        await this.settleCancelledAttempt(run.orgId, step, attempt);
      }
      await this.steps.update(
        run.id,
        step.pathKey,
        {
          status: 'cancelled',
          error: null,
          settledAt: now,
        },
        run.orgId,
      );
      await this.events.record(run.id, 'step.cancelled', {
        pathKey: step.pathKey,
        nodeId: step.nodeId,
        reason,
      });
    }
  }

  private async settleCancelledAttempt(
    orgId: string,
    step: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
  ): Promise<void> {
    const nowMs = this.clock.nowMs();
    const startedAtMs = Date.parse(attempt.startedAt);
    await this.steps.updateAttempt(
      step.id,
      attempt.attempt,
      {
        status: 'cancelled',
        settledAt: new Date(nowMs).toISOString(),
        durationMs: Number.isFinite(startedAtMs) ? Math.max(0, nowMs - startedAtMs) : null,
      },
      orgId,
    );
  }

  private async cancelAttemptSideEffect(
    run: WorkflowRunRecord,
    step: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
    reason: string,
  ): Promise<void> {
    try {
      await this.dispatchAttemptCancel(run, step, attempt, reason);
    } catch (error) {
      this.logger.warn(
        {
          orgId: run.orgId,
          runId: run.id,
          pathKey: step.pathKey,
          error: error instanceof Error ? error.message : String(error),
        },
        'workflow step cancellation side effect failed',
      );
    }
  }

  private async dispatchAttemptCancel(
    run: WorkflowRunRecord,
    step: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
    reason: string,
  ): Promise<void> {
    switch (step.nodeType) {
      case 'agent':
        await this.cancelAgentAttempt(run, attempt, reason);
        break;
      case 'script':
        await this.cancelScriptAttempt(run, step, attempt);
        break;
      case 'wait':
        await this.waitEvents.cancel({
          orgId: run.orgId,
          runId: run.id,
          stepPathKey: step.pathKey,
        });
        break;
      case 'human':
        await this.cancelHumanAttempt(run, step, attempt, reason);
        break;
      case 'subflow':
        await this.cancelSubflowAttempt(run, attempt, reason);
        break;
      default:
        break;
    }
  }

  private async cancelAgentAttempt(
    run: WorkflowRunRecord,
    attempt: WorkflowAttemptRecord,
    reason: string,
  ): Promise<void> {
    if (attempt.childRunId === null || attempt.childRunId === undefined || !attempt.childThreadId) {
      return;
    }
    await this.agentSteps.cancel({
      orgId: run.orgId,
      threadId: attempt.childThreadId,
      runId: attempt.childRunId,
      reason,
    });
  }

  private async cancelScriptAttempt(
    run: WorkflowRunRecord,
    step: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
  ): Promise<void> {
    await this.scripts.cancel({
      orgId: run.orgId,
      runId: run.id,
      stepPathKey: step.pathKey,
      ...(attempt.scriptRunId === null || attempt.scriptRunId === undefined
        ? {}
        : { scriptRunId: attempt.scriptRunId }),
    });
  }

  private async cancelHumanAttempt(
    run: WorkflowRunRecord,
    step: WorkflowStepRecord,
    attempt: WorkflowAttemptRecord,
    reason: string,
  ): Promise<void> {
    if (attempt.humanTaskId === null || attempt.humanTaskId === undefined) {
      return;
    }
    const task = await this.humanTasks.findById(attempt.humanTaskId);
    if (task === undefined || task.status !== 'pending') {
      return;
    }
    const updated = await this.humanTasks.update(run.orgId, task.id, {
      status: 'cancelled',
      answeredAt: null,
    });
    await this.events.record(run.id, 'human.cancelled', {
      taskId: task.id,
      pathKey: step.pathKey,
      reason,
    });
    if (updated !== undefined) {
      this.events.emitHuman(run, updated, 'cancelled');
    }
  }

  private async cancelSubflowAttempt(
    run: WorkflowRunRecord,
    attempt: WorkflowAttemptRecord,
    reason: string,
  ): Promise<void> {
    if (attempt.childWorkflowRunId === null || attempt.childWorkflowRunId === undefined) {
      return;
    }
    await this.cancelRun({
      orgId: run.orgId,
      runId: attempt.childWorkflowRunId,
      stopReason: 'parent-cancelled',
      reason,
    });
  }

  private async cancelPendingHumanTasks(run: WorkflowRunRecord, reason: string): Promise<void> {
    const tasks = await this.humanTasks.listByRun(run.orgId, run.id);
    for (const task of tasks) {
      if (task.status !== 'pending') {
        continue;
      }
      const updated = await this.humanTasks.update(run.orgId, task.id, {
        status: 'cancelled',
        answeredAt: null,
      });
      await this.events.record(run.id, 'human.cancelled', {
        taskId: task.id,
        ...(task.pathKey === undefined ? {} : { pathKey: task.pathKey }),
        reason,
      });
      if (updated !== undefined) {
        this.events.emitHuman(run, updated, 'cancelled');
      }
    }
  }
}
