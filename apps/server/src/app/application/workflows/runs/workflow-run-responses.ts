import type { GetWorkflowRunResponse, WorkflowRun } from '@harnesys/contracts';
import type { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import type { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import type { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import {
  toWorkflowRunPublic,
  toWorkflowStepPublic,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';

export async function loadRunDetail(input: {
  orgId: string;
  run: WorkflowRunRecord;
  steps: WorkflowStepRepositoryPort;
  humanTasks: WorkflowHumanTaskRepositoryPort;
  amendments: WorkflowAmendmentRepositoryPort;
  artifacts: WorkflowArtifactRepositoryPort;
}): Promise<GetWorkflowRunResponse> {
  const [stepRows, humanTasks, amendments, artifacts] = await Promise.all([
    input.steps.listByRun(input.run.id, input.orgId),
    input.humanTasks.listByRun(input.orgId, input.run.id),
    input.amendments.listByRun(input.orgId, input.run.id),
    input.artifacts.listByRun(input.orgId, input.run.id),
  ]);
  const steps = await Promise.all(
    stepRows.map(async (step) =>
      toWorkflowStepPublic(step, await input.steps.listAttempts(step.id, input.orgId)),
    ),
  );
  return {
    run: toWorkflowRunPublic(input.run),
    steps,
    humanTasks,
    amendments,
    artifacts,
  };
}

export function publicRun(record: WorkflowRunRecord): WorkflowRun {
  return toWorkflowRunPublic(record);
}
