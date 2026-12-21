import { Injectable } from '@harnesys/brix';
import type { ListWorkflowAmendmentsResponse } from '@harnesys/contracts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowRunNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';

@Injectable()
export class ListWorkflowAmendmentsUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly amendments: WorkflowAmendmentRepositoryPort,
  ) {}

  async execute(input: { orgId: string; runId: string }): Promise<ListWorkflowAmendmentsResponse> {
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    return { items: await this.amendments.listByRun(input.orgId, input.runId) };
  }
}
