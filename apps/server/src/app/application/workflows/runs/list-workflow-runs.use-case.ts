import { Injectable } from '@harnesys/brix';
import type { ListWorkflowRunsQuery, ListWorkflowRunsResponse } from '@harnesys/contracts';
import { toWorkflowRunPublic } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';

@Injectable()
export class ListWorkflowRunsUseCase {
  constructor(private readonly runs: WorkflowRunRepositoryPort) {}

  async execute(input: {
    orgId: string;
    query: ListWorkflowRunsQuery;
  }): Promise<ListWorkflowRunsResponse> {
    const page = await this.runs.list(input.orgId, {
      ...(input.query.workflowId === undefined ? {} : { workflowId: input.query.workflowId }),
      ...(input.query.status === undefined ? {} : { status: input.query.status }),
      ...(input.query.origin === undefined ? {} : { origin: input.query.origin }),
      ...(input.query.rootOnly === 'true' ? { rootOnly: true } : {}),
      ...(input.query.includeArchived === 'true' ? { includeArchived: true } : {}),
      ...(input.query.cursor === undefined ? {} : { cursor: input.query.cursor }),
      limit: input.query.limit,
    });
    return {
      items: page.items.map(toWorkflowRunPublic),
      nextCursor: page.nextCursor,
    };
  }
}
