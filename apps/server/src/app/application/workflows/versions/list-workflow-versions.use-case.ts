import { Injectable } from '@harnesys/brix';
import type { WorkflowVersion } from '@harnesys/contracts';
import type { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { requireWorkflowDefinition } from '../definitions/workflow.helpers.ts';

export interface ListWorkflowVersionsRequest {
  orgId: string;
  workflowId: string;
}

@Injectable()
export class ListWorkflowVersionsUseCase {
  constructor(private readonly repository: WorkflowDefinitionRepositoryPort) {}

  async execute(request: ListWorkflowVersionsRequest): Promise<WorkflowVersion[]> {
    await requireWorkflowDefinition(this.repository, request.orgId, request.workflowId);
    const versions = await this.repository.listVersions(request.orgId, request.workflowId);
    return [...versions].sort((left, right) => right.versionNumber - left.versionNumber);
  }
}
