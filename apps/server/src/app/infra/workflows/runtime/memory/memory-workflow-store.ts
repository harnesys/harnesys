import type {
  WorkflowAmendmentRecord,
  WorkflowArtifactRecord,
  WorkflowAttemptRecord,
  WorkflowEventRecord,
  WorkflowHumanTaskRecord,
  WorkflowRunRecord,
  WorkflowStepRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';

export function cloneValue<T>(value: T): T {
  return value === undefined ? value : (structuredClone(value) as T);
}

export class MemoryWorkflowStore {
  readonly runs = new Map<string, WorkflowRunRecord>();
  readonly steps = new Map<string, WorkflowStepRecord>();
  readonly attempts = new Map<string, WorkflowAttemptRecord>();
  readonly amendments = new Map<string, WorkflowAmendmentRecord>();
  readonly humanTasks = new Map<string, WorkflowHumanTaskRecord>();
  readonly artifacts = new Map<string, WorkflowArtifactRecord>();
  readonly events = new Map<string, WorkflowEventRecord[]>();
  readonly eventSeq = new Map<string, number>();
  readonly stepKey = (runId: string, pathKey: string): string => `${runId}\u0000${pathKey}`;
  readonly attemptKey = (stepId: string, attempt: number): string => `${stepId}\u0000${attempt}`;

  findRun(runId: string): WorkflowRunRecord | undefined {
    return this.runs.get(runId);
  }
}
