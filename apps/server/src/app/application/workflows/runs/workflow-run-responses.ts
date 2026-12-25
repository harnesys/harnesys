import type { GetWorkflowRunResponse, WorkflowRun } from '@harnesys/contracts';
import type { WorkflowAmendmentRepositoryPort } from '../../../domain/workflow/run/workflow-amendment-repository.port.ts';
import type { WorkflowArtifactRepositoryPort } from '../../../domain/workflow/run/workflow-artifact-repository.port.ts';
import { WorkflowEventRepositoryPort } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import type { WorkflowHumanTaskRepositoryPort } from '../../../domain/workflow/run/workflow-human-task-repository.port.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import {
  toWorkflowRunPublic,
  toWorkflowStepPublic,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowStepRepositoryPort } from '../../../domain/workflow/run/workflow-step-repository.port.ts';
import { llmTraceOfEvents } from './llm-step-trace.reader.ts';

export async function loadRunDetail(input: {
  orgId: string;
  run: WorkflowRunRecord;
  steps: WorkflowStepRepositoryPort;
  humanTasks: WorkflowHumanTaskRepositoryPort;
  amendments: WorkflowAmendmentRepositoryPort;
  artifacts: WorkflowArtifactRepositoryPort;
  events?: WorkflowEventRepositoryPort;
}): Promise<GetWorkflowRunResponse> {
  const [stepRows, humanTasks, amendments, artifacts] = await Promise.all([
    input.steps.listByRun(input.run.id, input.orgId),
    input.humanTasks.listByRun(input.orgId, input.run.id),
    input.amendments.listByRun(input.orgId, input.run.id),
    input.artifacts.listByRun(input.orgId, input.run.id),
  ]);
  const hasLlmStep = stepRows.some((step) => step.nodeType === 'llm');
  const events =
    hasLlmStep && input.events !== undefined
      ? await input.events.list(input.run.id, input.orgId)
      : [];
  const steps = (
    await Promise.all(
      stepRows.map(async (step) => {
        const attempts = await input.steps.listAttempts(step.id, input.orgId);
        if (step.nodeType !== 'llm' || events.length === 0) {
          return toWorkflowStepPublic(step, attempts);
        }
        const traceOf = (attempt: number) => llmTraceOfEvents(events, step.pathKey, attempt);
        const attemptTrace = new Map(
          attempts.map((attempt) => [attempt.attempt, traceOf(attempt.attempt)] as const),
        );
        const publicAttempts = attempts.map((attempt) => {
          const trace = attemptTrace.get(attempt.attempt);
          return trace === undefined || (trace.modelCallCount === 0 && trace.toolCallCount === 0)
            ? attempt
            : { ...attempt, llmTrace: trace };
        });
        const publicStep = toWorkflowStepPublic(step, publicAttempts);
        const currentTrace = attemptTrace.get(step.currentAttempt) ?? traceOf(step.currentAttempt);
        return currentTrace.modelCallCount === 0 && currentTrace.toolCallCount === 0
          ? publicStep
          : { ...publicStep, llmTrace: currentTrace };
      }),
    )
  ).sort((left, right) => {
    const leftStarted = left.startedAt ?? '\uffff';
    const rightStarted = right.startedAt ?? '\uffff';
    return leftStarted.localeCompare(rightStarted) || left.pathKey.localeCompare(right.pathKey);
  });
  const failed = steps.filter(
    (step) => step.status === 'failed' || step.status === 'indeterminate',
  );
  const failedPathKeys = new Set(failed.map((step) => step.pathKey));
  const containerTypes = new Set(['foreach', 'parallel', 'loop']);
  // A container whose failure mirrors a failed descendant adds no new root
  // cause: keep the descendant entry and avoid duplicate failedSteps noise.
  const failedSteps = failed
    .filter((step) => {
      if (!containerTypes.has(step.nodeType)) {
        return true;
      }
      const rootPathKey = step.error?.pathKey;
      if (rootPathKey === undefined || rootPathKey === step.pathKey) {
        return true;
      }
      return !failedPathKeys.has(rootPathKey);
    })
    .map((step) => ({
      pathKey: step.pathKey,
      nodeId: step.nodeId,
      nodeType: step.nodeType,
      status: step.status,
      ...(step.error?.code === undefined ? {} : { errorCode: step.error.code }),
      ...(step.error?.message === undefined ? {} : { message: step.error.message }),
    }));
  return {
    run: toWorkflowRunPublic(input.run),
    steps,
    failedSteps,
    humanTasks,
    amendments,
    artifacts,
  };
}

export function publicRun(record: WorkflowRunRecord): WorkflowRun {
  return toWorkflowRunPublic(record);
}
