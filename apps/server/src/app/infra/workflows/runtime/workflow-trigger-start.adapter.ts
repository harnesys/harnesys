import { Injectable } from '@harnesys/brix';
import {
  type WorkflowTriggerStartInput,
  WorkflowTriggerStartPort,
  type WorkflowTriggerStartResult,
  type WorkflowTriggerTargetRef,
} from '../../../application/addons/triggers/workflow-target.ts';
import { WorkflowRunLauncher } from '../../../application/workflows/runs/workflow-run-launcher.ts';
import { toActorRef } from '../../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { AddonException } from '../../../domain/addons/errors.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowRunValidationException } from '../../../domain/workflow/run/workflow-run.errors.ts';

/**
 * Triggers are owner-configured non-interactive starts (`schedule`, `webhook`,
 * `event`; `automation` is kept for future trigger origins that launch workflow
 * runs). The stored trigger configuration is the owner's confirmation, so
 * preflight confirmationRequired does not block these starts. Org enablement,
 * access, input validation, limits and budget checks still run in the launcher.
 */
const TRUSTED_TRIGGER_ORIGINS: ReadonlySet<string> = new Set([
  'schedule',
  'webhook',
  'event',
  'automation',
]);

/** SR-RUN implementation of TRIG's WorkflowTriggerStartPort. */
@Injectable()
export class WorkflowTriggerStartAdapter extends WorkflowTriggerStartPort {
  constructor(
    private readonly definitions: WorkflowDefinitionReaderPort,
    private readonly launcher: WorkflowRunLauncher,
    private readonly actors: ActorDirectoryPort,
  ) {
    super();
  }

  override async assertStartable(ref: WorkflowTriggerTargetRef): Promise<void> {
    await this.resolveVersionOrThrow(ref);
  }

  override async start(input: WorkflowTriggerStartInput): Promise<WorkflowTriggerStartResult> {
    const actor =
      input.actorUserId === null || input.actorUserId === undefined
        ? null
        : await this.actors.findByRef(input.orgId, 'user', input.actorUserId);
    try {
      const run = await this.launcher.launch({
        orgId: input.orgId,
        workflowId: input.workflowId,
        ...(input.workflowVersion === undefined ? {} : { versionId: input.workflowVersion }),
        inputs: input.inputs,
        origin: input.origin,
        originRef: input.originRef,
        idempotencyKey: input.idempotencyKey,
        confirm: TRUSTED_TRIGGER_ORIGINS.has(input.origin),
        initiator: actor === null ? null : toActorRef(actor),
      });
      return { runId: run.id };
    } catch (error) {
      if (error instanceof WorkflowRunValidationException) {
        throw new AddonException(
          'invalid_params',
          422,
          `workflow trigger could not start a run: ${error.message}`,
          { details: error.details, workflowId: input.workflowId, origin: input.origin },
        );
      }
      throw error;
    }
  }

  private async resolveVersionOrThrow(ref: WorkflowTriggerTargetRef): Promise<void> {
    const resolved = await this.definitions.resolvePublishedVersion(
      ref.orgId,
      ref.workflowId,
      ref.workflowVersion,
    );
    if (resolved === undefined) {
      throw new AddonException(
        'invalid_params',
        422,
        ref.workflowVersion === undefined
          ? `workflow ${ref.workflowId} has no active published version to trigger`
          : `workflow ${ref.workflowId} version ${ref.workflowVersion} is not published`,
        {
          workflowId: ref.workflowId,
          ...(ref.workflowVersion === undefined ? {} : { versionId: ref.workflowVersion }),
        },
      );
    }
  }
}
