import { Injectable } from '@harnesys/brix';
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

export interface SaveAmendmentAsVersionRequest {
  orgId: string;
  runId: string;
  amendmentId: string;
  actorId: string;
  changeNote?: string;
}

@Injectable()
export class SaveAmendmentAsVersionUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly amendments: WorkflowAmendmentRepositoryPort,
    private readonly writer: WorkflowVersionWriterPort,
    private readonly actors: WorkflowActorResolver,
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
    const actor = await this.actors.refOfActor(request.orgId, request.actorId);
    return await this.writer.saveDraftVersion({
      orgId: request.orgId,
      workflowId: run.definitionId,
      spec: amendment.derivedSpec,
      sourceRunId: run.id,
      amendmentId: amendment.id,
      actor,
      ...(request.changeNote === undefined ? {} : { changeNote: request.changeNote }),
    });
  }
}
