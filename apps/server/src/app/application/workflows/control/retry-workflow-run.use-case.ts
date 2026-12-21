import { Injectable } from '@harnesys/brix';
import type {
  RetryWorkflowRunBody,
  RetryWorkflowRunResponse,
  WorkflowPathKey,
} from '@harnesys/contracts';
import { validateWorkflowInputs } from 'harnesys';
import type { Principal } from '../../../domain/identity/principal.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import {
  WorkflowRunConflictException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import {
  toWorkflowRunPublic,
  type WorkflowRunRecord,
  type WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowAuditService } from '../runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';
import { WorkflowPlanLoader } from '../runs/workflow-plan-loader.ts';
import { RetryWorkflowStepUseCase } from './retry-workflow-step.use-case.ts';

interface RetryRunInput {
  orgId: string;
  runId: string;
  body: RetryWorkflowRunBody;
  principal?: Principal;
}

@Injectable()
export class RetryWorkflowRunUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly plans: WorkflowPlanLoader,
    private readonly retryStep: RetryWorkflowStepUseCase,
    private readonly events: WorkflowEventLogService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly actors: WorkflowActorResolver,
    private readonly audit: WorkflowAuditService,
    clock: WorkflowClockPort,
  ) {
    void clock;
  }

  async execute(input: RetryRunInput): Promise<RetryWorkflowRunResponse> {
    if (input.body.stepPathKey !== undefined) {
      return await this.retryStepPath(input, input.body.stepPathKey);
    }
    const run = await this.requireRun(input.orgId, input.runId);
    this.assertRunRetryable(run);
    const retryable = await this.retryableSteps(run);
    this.assertIndeterminateRetryKey(run, retryable, input.body.idempotencyKey);
    const nextInputs = await this.resolveNextInputs(run, input.body.input);
    await this.resetSteps(run, retryable, input.body.idempotencyKey);
    const updated = await this.runs.update(run.orgId, run.id, {
      status: 'queued',
      outcome: null,
      error: null,
      errorCode: null,
      stopReason: null,
      settledAt: null,
      outputs: null,
      verdict: null,
      waitingReason: null,
      ...(input.body.input === undefined ? {} : { inputs: nextInputs }),
    });
    if (updated === undefined) {
      throw new WorkflowRunNotFoundException(run.id);
    }
    await this.events.record(run.id, 'run.resumed', {
      retry: true,
      retrySteps: retryable.map((step) => step.pathKey),
      ...(input.body.reason === undefined ? {} : { reason: input.body.reason }),
    });
    this.events.emitRun(updated, 'updated');
    this.kicker.kick(updated.orgId, updated.id);
    await this.recordAudit(input, run.id, 'workflow.run.retry');
    return { run: toWorkflowRunPublic(updated) };
  }

  private async retryStepPath(
    input: RetryRunInput,
    pathKey: WorkflowPathKey,
  ): Promise<RetryWorkflowRunResponse> {
    await this.retryStep.execute({
      orgId: input.orgId,
      runId: input.runId,
      pathKey,
      body: {
        ...(input.body.input === undefined ? {} : { input: input.body.input }),
        ...(input.body.idempotencyKey === undefined
          ? {}
          : { idempotencyKey: input.body.idempotencyKey }),
        ...(input.body.reason === undefined ? {} : { reason: input.body.reason }),
      },
      ...(input.principal === undefined ? {} : { principal: input.principal }),
    });
    const run = await this.requireRun(input.orgId, input.runId);
    return { run: toWorkflowRunPublic(run) };
  }

  private async requireRun(orgId: string, runId: string): Promise<WorkflowRunRecord> {
    const run = await this.runs.find(orgId, runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(runId);
    }
    return run;
  }

  private assertRunRetryable(run: WorkflowRunRecord): void {
    if (run.status !== 'failed' && run.status !== 'cancelled' && run.status !== 'timeout') {
      throw new WorkflowRunConflictException(
        `workflow run is ${run.status}; only failed, cancelled or timeout runs can be retried`,
        { runId: run.id, status: run.status },
      );
    }
  }

  private async retryableSteps(run: WorkflowRunRecord): Promise<WorkflowStepRecord[]> {
    const allSteps = await this.steps.listByRun(run.id, run.orgId);
    return allSteps.filter(
      (step) =>
        step.status === 'failed' || step.status === 'indeterminate' || step.status === 'cancelled',
    );
  }

  private assertIndeterminateRetryKey(
    run: WorkflowRunRecord,
    retryable: readonly WorkflowStepRecord[],
    idempotencyKey: string | undefined,
  ): void {
    if (retryable.some((step) => step.status === 'indeterminate') && idempotencyKey === undefined) {
      throw new WorkflowRunValidationException(
        'retrying a run with indeterminate steps requires an explicit idempotencyKey',
        { runId: run.id, pathKeys: retryable.map((step) => step.pathKey) },
      );
    }
  }

  private async resolveNextInputs(run: WorkflowRunRecord, bodyInput: unknown): Promise<unknown> {
    if (bodyInput === undefined) {
      return run.inputs;
    }
    const loaded = await this.plans.loadSpec(run);
    const validation = validateWorkflowInputs(loaded.spec, bodyInput);
    if (!validation.ok) {
      throw new WorkflowRunValidationException(
        `retry inputs do not match inputSchema: ${validation.errors
          .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
          .join('; ')}`,
        { runId: run.id, errors: validation.errors },
      );
    }
    return bodyInput;
  }

  private async resetSteps(
    run: WorkflowRunRecord,
    retryable: readonly WorkflowStepRecord[],
    idempotencyKey: string | undefined,
  ): Promise<void> {
    for (const step of retryable) {
      await this.steps.update(
        run.id,
        step.pathKey,
        {
          status: 'queued',
          output: null,
          error: null,
          startedAt: null,
          settledAt: null,
          pendingIdempotencyKey: idempotencyKey ?? null,
        },
        run.orgId,
      );
    }
  }

  private async recordAudit(input: RetryRunInput, runId: string, action: string): Promise<void> {
    const actor =
      input.principal?.kind === 'user'
        ? await this.actors.refOfUser(input.orgId, input.principal.userId)
        : null;
    await this.audit.record({
      orgId: input.orgId,
      actor,
      action,
      resource: `workflow_run:${runId}`,
      result: 'ok',
    });
  }
}
