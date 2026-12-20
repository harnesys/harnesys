import type {
  WorkflowAttemptPatch,
  WorkflowAttemptRecord,
  WorkflowStepPatch,
  WorkflowStepRecord,
} from './workflow-run.ts';

/**
 * Step/attempt journal. Methods accept an optional trailing orgId because the
 * SQL tables are org-scoped; the coordinator/session always passes it.
 */
export abstract class WorkflowStepRepositoryPort {
  abstract listByRun(runId: string, orgId?: string): Promise<WorkflowStepRecord[]>;
  abstract find(
    runId: string,
    pathKey: string,
    orgId?: string,
  ): Promise<WorkflowStepRecord | undefined>;
  abstract findById(stepId: string, orgId?: string): Promise<WorkflowStepRecord | undefined>;
  abstract insert(step: WorkflowStepRecord, orgId?: string): Promise<WorkflowStepRecord>;
  abstract update(
    runId: string,
    pathKey: string,
    patch: WorkflowStepPatch,
    orgId?: string,
  ): Promise<WorkflowStepRecord | undefined>;
  abstract updateById(
    stepId: string,
    patch: WorkflowStepPatch,
    orgId?: string,
  ): Promise<WorkflowStepRecord | undefined>;
  abstract listAttempts(stepId: string, orgId?: string): Promise<WorkflowAttemptRecord[]>;
  abstract findAttempt(
    stepId: string,
    attempt: number,
    orgId?: string,
  ): Promise<WorkflowAttemptRecord | undefined>;
  abstract insertAttempt(
    attempt: WorkflowAttemptRecord,
    orgId?: string,
  ): Promise<WorkflowAttemptRecord>;
  abstract updateAttempt(
    stepId: string,
    attempt: number,
    patch: WorkflowAttemptPatch,
    orgId?: string,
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
