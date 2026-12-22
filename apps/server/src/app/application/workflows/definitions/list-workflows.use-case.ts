import { Injectable } from '@harnesys/brix';
import type { ListWorkflowsQuery, WorkflowDefinition } from '@harnesys/contracts';
import type { WorkflowDefinitionListFilter } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';
import { WorkflowDefinitionRepositoryPort } from '../../../domain/workflow/definition/workflow-definition.repository.port.ts';

export interface ListWorkflowsRequest {
  orgId: string;
  query: ListWorkflowsQuery;
}

@Injectable()
export class ListWorkflowsUseCase {
  constructor(private readonly repository: WorkflowDefinitionRepositoryPort) {}

  async execute(request: ListWorkflowsRequest): Promise<WorkflowDefinition[]> {
    const includeArchived =
      request.query.includeArchived === 'true' || request.query.status === 'archived';
    const filter: WorkflowDefinitionListFilter = {
      ...(request.query.query === undefined ? {} : { query: request.query.query }),
      ...(request.query.tag === undefined ? {} : { tag: request.query.tag }),
      ...(request.query.status === undefined ? {} : { status: request.query.status }),
      ...(includeArchived ? { includeArchived: true } : {}),
    };
    return await this.repository.listDefinitions(request.orgId, filter);
  }
}
