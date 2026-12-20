import { Injectable } from '@harnesys/brix';
import type { RetryWorkflowRunBody, RetryWorkflowRunResponse } from '@harnesys/contracts';
import { validateWorkflowInputs } from 'harnesys';
import type { Principal } from '../../../domain/identity/principal.ts';
import {
  WorkflowRunConflictException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import { toWorkflowRunPublic } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowAuditService } from '../runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';
import { WorkflowPlanLoader } from '../runs/workflow-plan-loader.ts';
import { RetryWorkflowStepUseCase } from './retry-workflow-step.use-case.ts';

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
    private readonly clock: WorkflowClockPort,
  ) {}

  async execute(input: {
    orgId: string;
    runId: string;
    body: RetryWorkflowRunBody;
    principal?: Principal;
  }): Promise<RetryWorkflowRunResponse> {
    if (input.body.stepPathKey !== undefined) {
      await this.retryStep.execute({
        orgId: input.orgId,
        runId: input.runId,
        pathKey: input.body.stepPathKey,
        body: {
          ...(input.body.input === undefined ? {} : { input: input.body.input }),
          ...(input.body.idempotencyKey === undefined
            ? {}
            : { idempotencyKey: input.body.idempotencyKey }),
          ...(input.body.reason === undefined ? {} : { reason: input.body.reason }),
        },
        ...(input.principal === undefined ? {} : { principal: input.principal }),
      });
      const run = await this.runs.find(input.orgId, input.runId);
      if (run === undefined) {
        throw new WorkflowRunNotFoundException(input.runId);
      }
      return { run: toWorkflowRunPublic(run) };
    }
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    if (
      run.status !== 'failed' &&
      run.status !== 'cancelled' &&
      run.status !== 'timeout'
    ) {
      throw new WorkflowRunConflictException(
        `workflow run is ${run.status}; only failed, cancelled or timeout runs can be retried`,
        { runId: run.id, status: run.status },
      );
    }
    const allSteps = await this.steps.listByRun(run.id, run.orgId);
    const retryable = allSteps.filter(
      (step) =>
        step.status === 'failed' || step.status === 'indeterminate' || step.status === 'cancelled',
    );
    if (
      retryable.some((step) => step.status === 'indeterminate') &&
      input.body.idempotencyKey === undefined
    ) {
      throw new WorkflowRunValidationException(
        'retrying a run with indeterminate steps requires an explicit idempotencyKey',
        { runId: run.id, pathKeys: retryable.map((step) => step.pathKey) },
      );
    }
    let nextInputs = run.inputs;
    if (input.body.input !== undefined) {
      const loaded = await this.plans.loadSpec(run);
      const validation = validateWorkflowInputs(loaded.spec, input.body.input);
      if (!validation.ok) {
        throw new WorkflowRunValidationException(
          `retry inputs do not match inputSchema: ${validation.errors
            .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
            .join('; ')}`,
          { runId: run.id, errors: validation.errors },
        );
      }
      nextInputs = input.body.input;
    }
    for (const step of retryable) {
      await this.steps.update(run.id, step.pathKey, {
        status: 'queued',
        output: null,
        error: null,
        startedAt: null,
        settledAt: null,
        pendingIdempotencyKey: input.body.idempotencyKey ?? null,
      }, run.orgId);
    }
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
    const actor =
      input.principal?.kind === 'user'
        ? await this.actors.refOfUser(input.orgId, input.principal.userId)
        : null;
    await this.audit.record({
      orgId: input.orgId,
      actor,
      action: 'workflow.run.retry',
      resource: `workflow_run:${run.id}`,
      result: 'ok',
    });
    return { run: toWorkflowRunPublic(updated) };
  }
}
