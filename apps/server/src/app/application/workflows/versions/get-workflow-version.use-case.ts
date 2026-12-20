import { Injectable } from '@harnesys/brix';
import type { WorkflowVersion } from '@harnesys/contracts';
import { WorkflowVersionNotFound } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import type { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { requireWorkflowDefinition } from '../definitions/workflow.helpers.ts';

export interface GetWorkflowVersionRequest {
  orgId: string;
  workflowId: string;
  versionId: string;
}

@Injectable()
export class GetWorkflowVersionUseCase {
  constructor(private readonly repository: WorkflowDefinitionRepositoryPort) {}

  async execute(request: GetWorkflowVersionRequest): Promise<WorkflowVersion> {
    await requireWorkflowDefinition(this.repository, request.orgId, request.workflowId);
    const version = await this.repository.getVersion(
      request.orgId,
      request.workflowId,
      request.versionId,
    );
    if (version === null || version.definitionId !== request.workflowId) {
      throw new WorkflowVersionNotFound(request.versionId);
    }
    return version;
  }
}
