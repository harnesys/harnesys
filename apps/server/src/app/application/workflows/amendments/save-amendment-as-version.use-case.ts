import { Injectable } from '@harnesys/brix';
import type { Principal } from '../../../domain/identity/principal.ts';
import {
  WorkflowAmendmentNotFoundException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import {
  WorkflowVersionWriterPort,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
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
  ) {}

  async execute(request: SaveAmendmentAsVersionRequest): Promise<{
    versionId: string;
    versionNumber?: number;
  }> {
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
    const actor =
      request.principal?.kind === 'user'
        ? await this.actors.refOfUser(request.orgId, request.principal.userId)
        : request.actorId === undefined
          ? null
          : await this.actors.refOfActor(request.orgId, request.actorId);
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
    return saved;
  }
}
