import type {
  GetWorkflowRunResponse,
  WorkflowHumanTask,
  WorkflowVersion,
} from '@harnesys/contracts';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isWorkflowVersion(value: unknown): value is WorkflowVersion {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.versionNumber === 'number' &&
    isRecord(value.spec)
  );
}

export function isRunDetail(value: unknown): value is GetWorkflowRunResponse {
  return (
    isRecord(value) &&
    isRecord(value.run) &&
    typeof value.run.id === 'string' &&
    Array.isArray(value.steps)
  );
}

export function isHumanTask(value: unknown): value is WorkflowHumanTask {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.runId === 'string' &&
    typeof value.status === 'string'
  );
}
