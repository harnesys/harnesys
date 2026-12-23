import { Injectable } from '@harnesys/brix';
import type {
  RetryWorkflowStepBody,
  RetryWorkflowStepResponse,
  WorkflowNode,
  WorkflowPathKey,
} from '@harnesys/contracts';
import {
  type CompiledWorkflowGraph,
  type CompiledWorkflowPlan,
  computeStepInputHash,
  planStepInvalidation,
} from 'harnesys';
import type { Principal } from '../../../domain/identity/principal.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import {
  WorkflowRunConflictException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import {
  isTerminalRun,
  toWorkflowRunPublic,
  toWorkflowStepPublic,
  type WorkflowRunPatch,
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
import { WorkflowRunCanceller } from './workflow-run-canceller.ts';

const OVERRIDE_PREFIX = 'override:';
const ACTIVE_STEP_STATUSES: ReadonlySet<string> = new Set([
  'queued',
  'running',
  'waiting',
  'waiting_capacity',
]);

interface RetryStepInput {
  orgId: string;
  runId: string;
  pathKey: WorkflowPathKey;
  body: RetryWorkflowStepBody;
  principal?: Principal;
}

interface LoadedNode {
  plan: CompiledWorkflowPlan;
  node: WorkflowNode;
}

function findNode(graph: CompiledWorkflowGraph, nodeId: string): WorkflowNode | undefined {
  for (const compiled of Object.values(graph.nodes)) {
    if (compiled.node.id === nodeId) {
      return compiled.node;
    }
    if (compiled.body !== undefined) {
      const found = findNode(compiled.body, nodeId);
      if (found !== undefined) {
        return found;
      }
    }
    for (const branch of compiled.branches ?? []) {
      const found = findNode(branch.graph, nodeId);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

@Injectable()
export class RetryWorkflowStepUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly plans: WorkflowPlanLoader,
    private readonly canceller: WorkflowRunCanceller,
    private readonly events: WorkflowEventLogService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly actors: WorkflowActorResolver,
    private readonly audit: WorkflowAuditService,
    private readonly clock: WorkflowClockPort,
  ) {}

  async execute(input: RetryStepInput): Promise<RetryWorkflowStepResponse> {
    const { run, step } = await this.loadContext(input);
    const restart = input.body.restart === true;
    this.assertRetryAllowed(run, step, input.body, restart);
    if (restart) {
      await this.canceller.cancelStepAttempts(run, step, input.body.reason ?? 'step restart');
    }
    const { plan, node } = await this.resolveNode(run, step);
    const nowIso = new Date(this.clock.nowMs()).toISOString();
    const inputPatch =
      input.body.input === undefined
        ? {}
        : {
            input: input.body.input,
            inputHash: `${OVERRIDE_PREFIX}${computeStepInputHash({ node, input: input.body.input })}`,
          };
    await this.steps.update(
      run.id,
      step.pathKey,
      {
        status: 'queued',
        output: null,
        error: null,
        startedAt: null,
        settledAt: null,
        pendingIdempotencyKey: input.body.idempotencyKey ?? null,
        ...inputPatch,
      },
      input.orgId,
    );
    await this.invalidateDownstream(run.id, input.orgId, plan, step.pathKey, step.nodeId);
    const runPatch = buildRunPatch(run);
    const updatedRun =
      Object.keys(runPatch).length > 0 ? await this.runs.update(run.orgId, run.id, runPatch) : run;
    await this.events.record(run.id, 'run.resumed', {
      retryStep: step.pathKey,
      restart,
      ...(input.body.reason === undefined ? {} : { reason: input.body.reason }),
    });
    await this.events.record(run.id, 'step.queued', {
      pathKey: step.pathKey,
      nodeId: step.nodeId,
      retry: true,
      restart,
      at: nowIso,
    });
    this.notifyUpdated(updatedRun);
    const response = await this.buildResponse(input, run, step, updatedRun);
    await this.recordAudit(input, run.id, step.pathKey, restart);
    return response;
  }

  private async loadContext(
    input: RetryStepInput,
  ): Promise<{ run: WorkflowRunRecord; step: WorkflowStepRecord }> {
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    const step = await this.steps.find(run.id, input.pathKey, input.orgId);
    if (step === undefined) {
      throw new WorkflowRunValidationException(`workflow step not found: ${input.pathKey}`, {
        runId: run.id,
        pathKey: input.pathKey,
      });
    }
    return { run, step };
  }

  private assertRetryAllowed(
    run: WorkflowRunRecord,
    step: WorkflowStepRecord,
    body: RetryWorkflowStepBody,
    restart: boolean,
  ): void {
    if (step.status === 'indeterminate' && body.idempotencyKey === undefined) {
      throw new WorkflowRunValidationException(
        `retrying indeterminate step ${step.pathKey} requires an explicit idempotencyKey`,
        { runId: run.id, pathKey: step.pathKey },
      );
    }
    if (restart) {
      if (step.status === 'ok') {
        throw new WorkflowRunConflictException(
          `step ${step.pathKey} is ok; completed steps cannot be retried`,
          { runId: run.id, pathKey: step.pathKey, status: step.status },
        );
      }
      if (isTerminalRun(run)) {
        throw new WorkflowRunConflictException(
          `step ${step.pathKey} is ${step.status}; cannot restart in a finished run (run is ${run.status}); retry failed, indeterminate or cancelled work without restart`,
          { runId: run.id, pathKey: step.pathKey, status: step.status, runStatus: run.status },
        );
      }
      if (!ACTIVE_STEP_STATUSES.has(step.status)) {
        throw new WorkflowRunConflictException(
          `step ${step.pathKey} is ${step.status}; restart=true restarts only an active attempt (queued, running or waiting)`,
          { runId: run.id, pathKey: step.pathKey, status: step.status },
        );
      }
      return;
    }
    if (!['failed', 'indeterminate', 'cancelled'].includes(step.status)) {
      throw new WorkflowRunConflictException(
        `step ${step.pathKey} is ${step.status}; only failed, indeterminate or cancelled steps can be retried (restart=true only restarts an active attempt)`,
        { runId: run.id, pathKey: step.pathKey, status: step.status },
      );
    }
  }

  private async resolveNode(run: WorkflowRunRecord, step: WorkflowStepRecord): Promise<LoadedNode> {
    const loaded = await this.plans.loadSpec(run);
    const node = findNode(loaded.plan.graph, step.nodeId);
    if (node === undefined) {
      throw new WorkflowRunValidationException(
        `node ${step.nodeId} for step ${step.pathKey} no longer exists in the active spec`,
        { runId: run.id, pathKey: step.pathKey, nodeId: step.nodeId },
      );
    }
    return { plan: loaded.plan, node };
  }

  private notifyUpdated(updatedRun: WorkflowRunRecord | undefined): void {
    if (updatedRun === undefined) {
      return;
    }
    this.events.emitRun(updatedRun, 'updated');
    if (updatedRun.status !== 'paused') {
      this.kicker.kick(updatedRun.orgId, updatedRun.id);
    }
  }

  private async recordAudit(
    input: RetryStepInput,
    runId: string,
    pathKey: string,
    restart: boolean,
  ): Promise<void> {
    const actor =
      input.principal?.kind === 'user'
        ? await this.actors.refOfUser(input.orgId, input.principal.userId)
        : null;
    await this.audit.record({
      orgId: input.orgId,
      actor,
      action: restart ? 'workflow.step.restart' : 'workflow.step.retry',
      resource: `workflow_run:${runId}/step:${pathKey}`,
      result: 'ok',
    });
  }

  private async buildResponse(
    input: RetryStepInput,
    run: WorkflowRunRecord,
    step: WorkflowStepRecord,
    updatedRun: WorkflowRunRecord | undefined,
  ): Promise<RetryWorkflowStepResponse> {
    const refreshedStep = await this.steps.find(run.id, step.pathKey, input.orgId);
    const refreshedRun = (await this.runs.find(input.orgId, run.id)) ?? updatedRun ?? run;
    const attempts =
      refreshedStep === undefined
        ? []
        : await this.steps.listAttempts(refreshedStep.id, input.orgId);
    return {
      step:
        refreshedStep === undefined
          ? toWorkflowStepPublic(step, attempts)
          : toWorkflowStepPublic(refreshedStep, attempts),
      run: toWorkflowRunPublic(refreshedRun),
    };
  }

  private async invalidateDownstream(
    runId: string,
    runOrgId: string,
    plan: CompiledWorkflowPlan,
    pathKey: WorkflowPathKey,
    nodeId: string,
  ): Promise<void> {
    const allSteps = await this.steps.listByRun(runId, runOrgId);
    const invalidation = planStepInvalidation({
      previousSteps: allSteps.map((row) => ({
        pathKey: row.pathKey,
        nodeId: row.nodeId,
        status: row.status,
        inputHash: row.inputHash,
        output: row.output,
        error: row.error,
        startedAt: row.startedAt,
        settledAt: row.settledAt,
        currentAttempt: row.currentAttempt,
      })),
      plan,
      changedNodeIds: [nodeId],
      changedPathKeys: [pathKey],
    });
    for (const invalidPathKey of invalidation.invalidatedPathKeys) {
      if (invalidPathKey === pathKey) {
        continue;
      }
      const row = allSteps.find((entry) => entry.pathKey === invalidPathKey);
      if (row === undefined) {
        continue;
      }
      if (row.status === 'queued') {
        continue;
      }
      await this.steps.update(
        runId,
        row.pathKey,
        {
          status: 'queued',
          output: null,
          error: null,
          startedAt: null,
          settledAt: null,
        },
        runOrgId,
      );
    }
  }
}

function buildRunPatch(run: WorkflowRunRecord): WorkflowRunPatch {
  if (run.status === 'paused') {
    return {};
  }
  if (isTerminalRun(run)) {
    return {
      status: 'queued',
      outcome: null,
      error: null,
      errorCode: null,
      stopReason: null,
      settledAt: null,
      outputs: null,
      verdict: null,
      waitingReason: null,
    };
  }
  return {
    status: 'queued',
    waitingReason: null,
    ...(run.stopReason === 'user-stop' ? { stopReason: null } : {}),
  };
}

export { OVERRIDE_PREFIX };
