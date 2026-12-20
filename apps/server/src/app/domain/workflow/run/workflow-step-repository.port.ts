import type {
  WorkflowAttemptPatch,
  WorkflowAttemptRecord,
  WorkflowStepPatch,
  WorkflowStepRecord,
} from './workflow-run.ts';

export abstract class WorkflowStepRepositoryPort {
  abstract listByRun(runId: string): Promise<WorkflowStepRecord[]>;
  abstract find(runId: string, pathKey: string): Promise<WorkflowStepRecord | undefined>;
  abstract findById(stepId: string): Promise<WorkflowStepRecord | undefined>;
  abstract insert(step: WorkflowStepRecord): Promise<WorkflowStepRecord>;
  abstract update(
    runId: string,
    pathKey: string,
    patch: WorkflowStepPatch,
  ): Promise<WorkflowStepRecord | undefined>;
  abstract updateById(stepId: string, patch: WorkflowStepPatch): Promise<WorkflowStepRecord | undefined>;
  abstract listAttempts(stepId: string): Promise<WorkflowAttemptRecord[]>;
  abstract findAttempt(stepId: string, attempt: number): Promise<WorkflowAttemptRecord | undefined>;
  abstract insertAttempt(attempt: WorkflowAttemptRecord): Promise<WorkflowAttemptRecord>;
  abstract updateAttempt(
    stepId: string,
    attempt: number,
    patch: WorkflowAttemptPatch,
  ): Promise<WorkflowAttemptRecord | undefined>;
  /** Active agent attempts across all runs in an org for the workflowAgentConcurrency pool. */
  abstract countActiveAgentAttempts(orgId: string): Promise<number>;
  /** Running attempts whose step is an effect executor (not transform) for crash reconciliation. */
  abstract listRunningAttempts(orgId: string): Promise<WorkflowAttemptRecord[]>;
}

export interface WorkflowAttemptWithStep {
  step: WorkflowStepRecord;
  attempt: WorkflowAttemptRecord;
}
