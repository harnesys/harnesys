import { Injectable } from '@harnesys/brix';
import type {
  ListWorkflowHumanTasksQuery,
  ListWorkflowHumanTasksResponse,
  WorkflowHumanTask,
} from '@harnesys/contracts';
import type { WorkflowHumanTaskRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowDefinitionReaderPort } from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';

@Injectable()
export class ListWorkflowHumanTasksUseCase {
  constructor(
    private readonly tasks: WorkflowHumanTaskRepositoryPort,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly definitions: WorkflowDefinitionReaderPort,
  ) {}

  async execute(input: {
    orgId: string;
    query: ListWorkflowHumanTasksQuery;
  }): Promise<ListWorkflowHumanTasksResponse> {
    const rows = await this.tasks.list(input.orgId, {
      ...(input.query.status === undefined ? {} : { status: input.query.status }),
      ...(input.query.runId === undefined ? {} : { runId: input.query.runId }),
      ...(input.query.workflowId === undefined ? {} : { workflowId: input.query.workflowId }),
      limit: input.query.limit,
    });
    const items: WorkflowHumanTask[] = [];
    for (const task of rows) {
      items.push(await this.enrich(input.orgId, task));
    }
    return { items };
  }

  private async enrich(orgId: string, task: WorkflowHumanTaskRecord): Promise<WorkflowHumanTask> {
    const run = await this.runs.find(orgId, task.runId);
    if (run === undefined) {
      return { ...task };
    }
    let workflowName = run.definitionName;
    if (workflowName === undefined) {
      workflowName = (await this.definitions.findDefinition(orgId, run.definitionId))?.name;
    }
    return {
      ...task,
      workflowId: run.definitionId,
      ...(workflowName === undefined ? {} : { workflowName }),
      runStatus: run.status,
    };
  }
}
