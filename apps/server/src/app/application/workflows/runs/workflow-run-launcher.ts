import { Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  WorkflowBudget,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
} from '@harnesys/contracts';
import {
  preflightWorkflow,
  compileWorkflow,
  validateWorkflowInputs,
  WorkflowValidationError,
} from 'harnesys';
import {
  WorkflowRunConflictException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { emptyRunUsage } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowRuntimeSettingsPort } from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';

export interface LaunchWorkflowRunInput {
  orgId: string;
  workflowId: string;
  versionId?: string;
  inputs: Record<string, unknown>;
  origin: WorkflowRunOrigin;
  originRef?: WorkflowRunOriginRef;
  idempotencyKey?: string;
  budget?: WorkflowBudget;
  initiator: ActorRef | null;
  parentRunId?: string;
  parentStepPath?: string;
}

@Injectable()
export class WorkflowRunLauncher {
  constructor(
    private readonly definitions: WorkflowDefinitionReaderPort,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly events: WorkflowEventLogService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly settings: WorkflowRuntimeSettingsPort,
    private readonly clock: WorkflowClockPort,
  ) {}

  async launch(input: LaunchWorkflowRunInput): Promise<WorkflowRunRecord> {
    if (input.idempotencyKey !== undefined) {
      const existing = await this.runs.findByIdempotencyKey(input.orgId, input.idempotencyKey);
      if (existing !== undefined) {
        return existing;
      }
    }
    const resolved = await this.definitions.resolvePublishedVersion(
      input.orgId,
      input.workflowId,
      input.versionId,
    );
    if (resolved === undefined) {
      throw new WorkflowRunValidationException(
        input.versionId === undefined
          ? `workflow ${input.workflowId} has no published version to run`
          : `workflow ${input.workflowId} version ${input.versionId} was not found or is not published`,
        {
          code: input.versionId === undefined ? 'workflow_not_found' : 'version_not_published',
          workflowId: input.workflowId,
          ...(input.versionId === undefined ? {} : { versionId: input.versionId }),
        },
      );
    }
    let spec = resolved.spec;
    try {
      spec = compileWorkflow(spec, { validate: true }).spec;
    } catch (error) {
      if (error instanceof WorkflowValidationError) {
        throw new WorkflowRunValidationException(
          `workflow definition is invalid: ${error.message}`,
          { code: 'internal_error', issues: error.issues },
        );
      }
      throw error;
    }
    const inputValidation = validateWorkflowInputs(spec, input.inputs);
    if (!inputValidation.ok) {
      throw new WorkflowRunValidationException(
        `workflow inputs do not match inputSchema: ${inputValidation.errors
          .map((entry) => `${entry.path.join('.') || '$'}: ${entry.message}`)
          .join('; ')}`,
        { code: 'validation_error', errors: inputValidation.errors },
      );
    }
    const runtimeSettings = await this.settings.load(input.orgId);
    const preflight = preflightWorkflow(spec, input.inputs, {
      limits: { agentConcurrencyDefault: runtimeSettings.workflowAgentConcurrency },
    });
    const blocking = preflight.warnings.filter((warning) => warning.severity === 'error');
    if (blocking.length > 0) {
      throw new WorkflowRunValidationException(
        `workflow preflight failed: ${blocking.map((warning) => warning.message).join('; ')}`,
        { code: 'validation_error', warnings: blocking },
      );
    }
    const now = new Date(this.clock.nowMs()).toISOString();
    const budget = normalizeBudget(input.budget ?? spec.budget);
    const record: WorkflowRunRecord = {
      id: this.clock.newId(),
      orgId: input.orgId,
      definitionId: input.workflowId,
      versionId: resolved.versionId,
      ...(resolved.workflowName === undefined ? {} : { definitionName: resolved.workflowName }),
      ...(resolved.versionNumber === undefined ? {} : { versionNumber: resolved.versionNumber }),
      currentAmendmentId: null,
      origin: input.origin,
      ...(input.originRef === undefined ? {} : { originRef: input.originRef }),
      initiator: input.initiator,
      status: 'queued',
      outcome: null,
      inputs: input.inputs,
      outputs: null,
      verdict: null,
      ...(budget === undefined ? {} : { budget }),
      usage: emptyRunUsage(),
      parentRunId: input.parentRunId ?? null,
      parentStepPath: input.parentStepPath ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      leaseOwner: null,
      leaseExpiresAt: null,
      leaseEpoch: 0,
      stopReason: null,
      errorCode: null,
      error: null,
      waitingReason: null,
      createdAt: now,
      startedAt: null,
      settledAt: null,
    };
    let inserted: WorkflowRunRecord;
    try {
      inserted = await this.runs.insert(record);
    } catch (error) {
      if (input.idempotencyKey !== undefined && error instanceof WorkflowRunConflictException) {
        const existing = await this.runs.findByIdempotencyKey(input.orgId, input.idempotencyKey);
        if (existing !== undefined) {
          return existing;
        }
      }
      throw error;
    }
    await this.events.record(inserted.id, 'run.queued', {
      workflowId: inserted.definitionId,
      versionId: inserted.versionId,
      origin: inserted.origin,
    }, input.orgId);
    this.events.emitRun(inserted, 'created');
    this.kicker.kick(input.orgId, inserted.id);
    return inserted;
  }
}

function normalizeBudget(budget: WorkflowBudget | undefined): WorkflowBudget | undefined {
  if (budget === undefined) {
    return undefined;
  }
  return { ...budget, onExhaustion: budget.onExhaustion ?? 'error' };
}
