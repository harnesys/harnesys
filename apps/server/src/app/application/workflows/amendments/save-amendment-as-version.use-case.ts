import { Inject, Injectable } from '@harnesys/brix';
import type { ActorRef, SaveAmendmentAsVersionResponse } from '@harnesys/contracts';
import type { Principal } from '../../../domain/identity/principal.ts';
import { WorkflowDefinitionEventsPort } from '../../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowVersionWriterPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import {
  WorkflowAmendmentNotFoundException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowAuditService } from '../runs/workflow-audit.service.ts';

export interface SaveAmendmentAsVersionRequest {
  orgId: string;
  runId: string;
  amendmentId: string;
  actorId?: string;
  principal?: Principal;
  changeNote?: string;
}

@Injectable()
export class SaveAmendmentAsVersionUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly amendments: WorkflowAmendmentRepositoryPort,
    private readonly writer: WorkflowVersionWriterPort,
    private readonly actors: WorkflowActorResolver,
    private readonly audit?: WorkflowAuditService,
    @Inject(WorkflowDefinitionEventsPort)
    private readonly events?: WorkflowDefinitionEventsPort,
  ) {}

  async execute(request: SaveAmendmentAsVersionRequest): Promise<SaveAmendmentAsVersionResponse> {
    const run = await this.runs.find(request.orgId, request.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(request.runId);
    }
    const amendment = await this.amendments.find(request.orgId, request.amendmentId);
    if (amendment === undefined || amendment.runId !== run.id) {
      throw new WorkflowAmendmentNotFoundException(request.amendmentId);
    }
    if (request.changeNote !== undefined && request.changeNote.length > 2000) {
      throw new WorkflowRunValidationException('changeNote exceeds 2000 characters', {
        amendmentId: amendment.id,
      });
    }
    let actor: ActorRef | null = null;
    if (request.principal?.kind === 'user') {
      actor = await this.actors.refOfUser(request.orgId, request.principal.userId);
    } else if (request.actorId !== undefined) {
      actor = await this.actors.refOfActor(request.orgId, request.actorId);
    }
    if (request.principal === undefined && request.actorId === undefined) {
      throw new WorkflowRunValidationException('actorId or principal is required', {
        amendmentId: amendment.id,
      });
    }
    const saved = await this.writer.saveDraftVersion({
      orgId: request.orgId,
      workflowId: run.definitionId,
      spec: amendment.derivedSpec,
      sourceRunId: run.id,
      amendmentId: amendment.id,
      actor,
      ...(request.changeNote === undefined ? {} : { changeNote: request.changeNote }),
    });
    if (this.audit !== undefined) {
      await this.audit.record({
        orgId: request.orgId,
        actor,
        action: 'workflow_amendment_saved_as_version',
        resource: `workflow:${run.definitionId}:version:${saved.versionId}`,
        result: 'ok',
      });
    }
    this.events?.emit({
      type: 'definition',
      action: 'version_saved',
      orgId: request.orgId,
      workflowId: run.definitionId,
      versionId: saved.versionId,
      ...(saved.definition === undefined ? {} : { definition: saved.definition }),
      ...(saved.version === undefined ? {} : { version: saved.version }),
      ...(saved.versions === undefined ? {} : { versions: saved.versions }),
      at: new Date().toISOString(),
    });
    return saved;
  }
}
