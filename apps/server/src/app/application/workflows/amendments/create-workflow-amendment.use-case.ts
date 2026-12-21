import { Injectable } from '@harnesys/brix';
import type {
  ActorRef,
  CreateWorkflowAmendmentBody,
  CreateWorkflowAmendmentResponse,
  WorkflowSpec,
} from '@harnesys/contracts';
import {
  applyWorkflowPatch,
  hashWorkflowValue,
  hasWorkflowSpecChanges,
  validateWorkflowAmendment,
  validateWorkflowSpec,
  type WorkflowAmendmentValidationResult,
} from 'harnesys';
import type { Principal } from '../../../domain/identity/principal.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import {
  WorkflowAmendmentConflictException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import type {
  WorkflowAmendmentRecord,
  WorkflowRunRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { isTerminalRun } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';

interface CreateAmendmentInput {
  orgId: string;
  runId: string;
  body: CreateWorkflowAmendmentBody;
  principal?: Principal;
}

interface AmendmentBase {
  previous: WorkflowAmendmentRecord | undefined;
  effectiveBase: WorkflowSpec;
}

interface ValidatedAmendment {
  result: WorkflowAmendmentValidationResult;
  derivedSpec: WorkflowSpec;
}

@Injectable()
export class CreateWorkflowAmendmentUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly amendments: WorkflowAmendmentRepositoryPort,
    private readonly definitions: WorkflowDefinitionReaderPort,
    private readonly actors: WorkflowActorResolver,
    private readonly events: WorkflowEventLogService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly clock: WorkflowClockPort,
  ) {}

  async execute(input: CreateAmendmentInput): Promise<CreateWorkflowAmendmentResponse> {
    const run = await this.loadRun(input);
    const { previous, effectiveBase } = await this.loadBase(input, run);
    this.assertPatchMatches(input, run, effectiveBase);
    const validated = await this.validate(input, run, effectiveBase);
    const actorRef = await this.resolveActor(input);
    const record = this.buildRecord(input, run, previous, validated.derivedSpec, actorRef);
    await this.amendments.insert(record, input.orgId);
    const updated = await this.runs.update(input.orgId, run.id, {
      currentAmendmentId: record.id,
    });
    await this.recordEvent(input, run, record, validated.result);
    this.notifyUpdated(updated);
    return { amendment: record };
  }

  private async loadRun(input: CreateAmendmentInput): Promise<WorkflowRunRecord> {
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    if (isTerminalRun(run)) {
      throw new WorkflowAmendmentConflictException(
        `workflow run ${run.id} is already ${run.status}; amendments only apply to unfinished runs`,
        { runId: run.id, status: run.status },
      );
    }
    if (input.body.baseVersionId !== run.versionId) {
      throw new WorkflowRunValidationException(
        `amendment baseVersionId must be the run base version ${run.versionId}`,
        { runId: run.id, baseVersionId: input.body.baseVersionId, expected: run.versionId },
      );
    }
    return run;
  }

  private async loadBase(
    input: CreateAmendmentInput,
    run: WorkflowRunRecord,
  ): Promise<AmendmentBase> {
    const version = await this.definitions.resolveVersion(
      input.orgId,
      run.definitionId,
      run.versionId,
    );
    if (version === undefined) {
      throw new WorkflowRunValidationException(`workflow version ${run.versionId} was not found`, {
        runId: run.id,
        workflowId: run.definitionId,
        versionId: run.versionId,
      });
    }
    const previousAmendmentId = input.body.previousAmendmentId ?? run.currentAmendmentId;
    const previous =
      previousAmendmentId === null || previousAmendmentId === undefined
        ? undefined
        : await this.amendments.find(input.orgId, previousAmendmentId);
    if (
      previousAmendmentId !== null &&
      previousAmendmentId !== undefined &&
      previous === undefined
    ) {
      throw new WorkflowRunValidationException(
        `previous amendment ${previousAmendmentId} was not found on run ${run.id}`,
        { runId: run.id, previousAmendmentId },
      );
    }
    if (previous !== undefined && previous.runId !== run.id) {
      throw new WorkflowRunValidationException(
        `previous amendment ${previous.id} belongs to a different run`,
        { runId: run.id, previousAmendmentId: previous.id },
      );
    }
    return { previous, effectiveBase: previous?.derivedSpec ?? version.spec };
  }

  private assertPatchMatches(
    input: CreateAmendmentInput,
    run: WorkflowRunRecord,
    effectiveBase: WorkflowSpec,
  ): void {
    if (input.body.patch.length === 0) {
      return;
    }
    const patched = applyWorkflowPatch(effectiveBase, input.body.patch);
    if (!patched.ok) {
      throw new WorkflowRunValidationException(
        `amendment patch failed at op ${patched.error.opIndex} (${patched.error.path}): ${patched.error.message}`,
        { runId: run.id, patchError: patched.error },
      );
    }
    const parsed = validateWorkflowSpec(patched.value);
    if (!parsed.valid || parsed.spec === undefined) {
      throw new WorkflowRunValidationException(
        'amendment patch result is not a valid workflow spec',
        { issues: parsed.issues },
      );
    }
    if (hashWorkflowValue(parsed.spec) !== hashWorkflowValue(input.body.derivedSpec)) {
      throw new WorkflowRunValidationException(
        'amendment patch result does not match derivedSpec',
        {
          runId: run.id,
        },
      );
    }
  }

  private async validate(
    input: CreateAmendmentInput,
    run: WorkflowRunRecord,
    effectiveBase: WorkflowSpec,
  ): Promise<ValidatedAmendment> {
    const stepRows = await this.steps.listByRun(run.id, input.orgId);
    const validation = validateWorkflowAmendment({
      baseSpec: effectiveBase,
      derivedSpec: input.body.derivedSpec,
      steps: stepRows.map((step) => ({
        pathKey: step.pathKey,
        nodeId: step.nodeId,
        status: step.status,
        startedAt: step.startedAt,
        settledAt: step.settledAt,
        currentAttempt: step.currentAttempt,
      })),
    });
    if (!validation.valid || validation.derivedSpec === undefined) {
      throw new WorkflowRunValidationException(
        `amendment validation failed: ${formatValidationIssues(validation)}`,
        { runId: run.id, issues: validation.issues },
      );
    }
    if (validation.diff !== undefined && !hasWorkflowSpecChanges(validation.diff)) {
      throw new WorkflowRunValidationException('amendment does not change the workflow spec', {
        runId: run.id,
      });
    }
    return { result: validation, derivedSpec: validation.derivedSpec };
  }

  private async resolveActor(input: CreateAmendmentInput): Promise<ActorRef | null> {
    return input.principal?.kind === 'user'
      ? await this.actors.refOfUser(input.orgId, input.principal.userId)
      : null;
  }

  private buildRecord(
    input: CreateAmendmentInput,
    run: WorkflowRunRecord,
    previous: WorkflowAmendmentRecord | undefined,
    derivedSpec: WorkflowSpec,
    actorRef: ActorRef | null,
  ): WorkflowAmendmentRecord {
    return {
      id: this.clock.newId(),
      runId: run.id,
      baseVersionId: run.versionId,
      previousAmendmentId: previous?.id ?? null,
      derivedSpec,
      patch: input.body.patch,
      createdBy: actorRef,
      ...(input.body.reason === undefined ? {} : { reason: input.body.reason }),
      createdAt: new Date(this.clock.nowMs()).toISOString(),
    };
  }

  private async recordEvent(
    input: CreateAmendmentInput,
    run: WorkflowRunRecord,
    record: WorkflowAmendmentRecord,
    validation: WorkflowAmendmentValidationResult,
  ): Promise<void> {
    await this.events.record(
      run.id,
      'amendment.created',
      {
        amendmentId: record.id,
        previousAmendmentId: record.previousAmendmentId ?? null,
        changedNodeIds: validation.diff?.changedNodeIds ?? [],
        addedNodeIds: validation.diff?.addedNodeIds ?? [],
        removedNodeIds: validation.diff?.removedNodeIds ?? [],
      },
      input.orgId,
    );
  }

  private notifyUpdated(updated: WorkflowRunRecord | undefined): void {
    if (updated === undefined) {
      return;
    }
    this.events.emitRun(updated, 'updated');
    if (updated.status === 'queued' || updated.status === 'waiting') {
      this.kicker.kick(updated.orgId, updated.id);
    }
  }
}

function formatValidationIssues(validation: WorkflowAmendmentValidationResult): string {
  return validation.issues
    .filter((issue) => issue.severity === 'error')
    .map((issue) => `${issue.code}: ${issue.message}`)
    .join('; ');
}
