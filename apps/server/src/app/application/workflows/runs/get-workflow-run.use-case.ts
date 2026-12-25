import { Injectable } from '@harnesys/brix';
import type { GetWorkflowRunResponse } from '@harnesys/contracts';
import { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { WorkflowEventRepositoryPort } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import { WorkflowRunNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { loadRunDetail } from './workflow-run-responses.ts';

@Injectable()
export class GetWorkflowRunUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly steps: WorkflowStepRepositoryPort,
    private readonly humanTasks: WorkflowHumanTaskRepositoryPort,
    private readonly amendments: WorkflowAmendmentRepositoryPort,
    private readonly artifacts: WorkflowArtifactRepositoryPort,
    private readonly events?: WorkflowEventRepositoryPort,
  ) {}

  async execute(input: { orgId: string; runId: string }): Promise<GetWorkflowRunResponse> {
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    return await loadRunDetail({
      orgId: input.orgId,
      run,
      steps: this.steps,
      humanTasks: this.humanTasks,
      amendments: this.amendments,
      artifacts: this.artifacts,
      ...(this.events === undefined ? {} : { events: this.events }),
    });
  }
}
