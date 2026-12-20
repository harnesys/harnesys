import { Injectable } from '@harnesys/brix';
import type {
  RetryWorkflowStepBody,
  RetryWorkflowStepResponse,
  WorkflowNode,
  WorkflowPathKey,
} from '@harnesys/contracts';
import {
  compileWorkflow,
  computeStepInputHash,
  planStepInvalidation,
  type CompiledWorkflowGraph,
} from 'harnesys';
import type { Principal } from '../../../domain/identity/principal.ts';
import {
  WorkflowRunConflictException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import {
  isTerminalRun,
  toWorkflowRunPublic,
  toWorkflowStepPublic,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowAuditService } from '../runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';
import { WorkflowPlanLoader } from '../runs/workflow-plan-loader.ts';
import { WorkflowRunCanceller } from './workflow-run-canceller.ts';

const OVERRIDE_PREFIX = 'override:';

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

  async execute(input: {
    orgId: string;
    runId: string;
    pathKey: WorkflowPathKey;
    body: RetryWorkflowStepBody;
    principal?: Principal;
  }): Promise<RetryWorkflowStepResponse> {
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
    const restart = input.body.restart === true;
    if (!restart && !['failed', 'indeterminate', 'cancelled'].includes(step.status)) {
      throw new WorkflowRunConflictException(
        `step ${step.pathKey} is ${step.status}; use restart=true to restart a completed or active step`,
        { runId: run.id, pathKey: step.pathKey, status: step.status },
      );
    }
    if (
      !restart &&
      step.status === 'indeterminate' &&
      input.body.idempotencyKey === undefined
    ) {
      throw new WorkflowRunValidationException(
        `retrying indeterminate step ${step.pathKey} requires an explicit idempotencyKey`,
        { runId: run.id, pathKey: step.pathKey },
      );
    }
    if (restart) {
      await this.canceller.cancelStepAttempts(run, step, input.body.reason ?? 'step restart');
    }
    const loaded = await this.plans.loadSpec(run);
    const node = findNode(loaded.plan.graph, step.nodeId);
    if (node === undefined) {
      throw new WorkflowRunValidationException(
        `node ${step.nodeId} for step ${step.pathKey} no longer exists in the active spec`,
        { runId: run.id, pathKey: step.pathKey, nodeId: step.nodeId },
      );
    }
    const nowIso = new Date(this.clock.nowMs()).toISOString();
    const inputPatch =
      input.body.input === undefined
        ? {}
        : {
            input: input.body.input,
            inputHash: `${OVERRIDE_PREFIX}${computeStepInputHash({ node, input: input.body.input })}`,
          };
    await this.steps.update(run.id, step.pathKey, {
      status: 'queued',
      output: null,
      error: null,
      startedAt: null,
      settledAt: null,
      pendingIdempotencyKey: input.body.idempotencyKey ?? null,
      ...inputPatch,
    }, input.orgId);
    await this.invalidateDownstream(run.id, input.orgId, loaded.plan, step.pathKey, step.nodeId);
    const runPatch =
      isTerminalRun(run) || run.status === 'paused'
        ? run.status === 'paused'
          ? {}
          : {
              status: 'queued' as const,
              outcome: null,
              error: null,
              errorCode: null,
              stopReason: null,
              settledAt: null,
              outputs: null,
              verdict: null,
              waitingReason: null,
            }
        : {
            status: 'queued' as const,
            waitingReason: null,
            ...(run.stopReason === 'user-stop' ? { stopReason: null } : {}),
          };
    const updatedRun =
      Object.keys(runPatch).length > 0
        ? await this.runs.update(run.orgId, run.id, runPatch)
        : run;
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
    if (updatedRun !== undefined) {
      this.events.emitRun(updatedRun, 'updated');
      if (updatedRun.status !== 'paused') {
        this.kicker.kick(updatedRun.orgId, updatedRun.id);
      }
    }
    const refreshedStep = await this.steps.find(run.id, step.pathKey, input.orgId);
    const refreshedRun = (await this.runs.find(input.orgId, run.id)) ?? updatedRun ?? run;
    const attempts = refreshedStep === undefined ? [] : await this.steps.listAttempts(refreshedStep.id, input.orgId);
    const actor =
      input.principal?.kind === 'user'
        ? await this.actors.refOfUser(input.orgId, input.principal.userId)
        : null;
    await this.audit.record({
      orgId: input.orgId,
      actor,
      action: restart ? 'workflow.step.restart' : 'workflow.step.retry',
      resource: `workflow_run:${run.id}/step:${step.pathKey}`,
      result: 'ok',
    });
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
    plan: ReturnType<typeof compileWorkflow>,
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
      await this.steps.update(runId, row.pathKey, {
        status: 'queued',
        output: null,
        error: null,
        startedAt: null,
        settledAt: null,
      }, runOrgId);
    }
  }
}

export { OVERRIDE_PREFIX };
