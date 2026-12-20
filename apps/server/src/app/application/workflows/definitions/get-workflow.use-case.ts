import { Injectable } from '@harnesys/brix';
import type { WorkflowDefinition } from '@harnesys/contracts';
import type { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { requireWorkflowDefinition } from './workflow.helpers.ts';

export interface GetWorkflowRequest {
  orgId: string;
  workflowId: string;
}

@Injectable()
export class GetWorkflowUseCase {
  constructor(private readonly repository: WorkflowDefinitionRepositoryPort) {}

  async execute(request: GetWorkflowRequest): Promise<WorkflowDefinition> {
    return await requireWorkflowDefinition(this.repository, request.orgId, request.workflowId);
  }
}
