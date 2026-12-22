import type {
  WorkflowLeaseClaimInput,
  WorkflowLeaseClaimResult,
  WorkflowLeasedUpdateInput,
  WorkflowLeaseReleaseInput,
  WorkflowLeaseRenewInput,
  WorkflowRunListFilter,
  WorkflowRunListPage,
  WorkflowRunPatch,
  WorkflowRunRecord,
} from './workflow-run.ts';

export abstract class WorkflowRunRepositoryPort {
  abstract find(orgId: string, runId: string): Promise<WorkflowRunRecord | undefined>;
  abstract findByIdempotencyKey(
    orgId: string,
    idempotencyKey: string,
  ): Promise<WorkflowRunRecord | undefined>;
  abstract insert(record: WorkflowRunRecord): Promise<WorkflowRunRecord>;
  abstract update(
    orgId: string,
    runId: string,
    patch: WorkflowRunPatch,
  ): Promise<WorkflowRunRecord | undefined>;
  abstract list(orgId: string, filter: WorkflowRunListFilter): Promise<WorkflowRunListPage>;
  abstract listByDefinition(orgId: string, definitionId: string): Promise<WorkflowRunRecord[]>;
  abstract listRecoverable(orgId: string, limit?: number): Promise<WorkflowRunRecord[]>;
  abstract listChildRuns(orgId: string, parentRunId: string): Promise<WorkflowRunRecord[]>;
  abstract claimLease(input: WorkflowLeaseClaimInput): Promise<WorkflowLeaseClaimResult>;
  abstract renewLease(input: WorkflowLeaseRenewInput): Promise<boolean>;
  abstract releaseLease(input: WorkflowLeaseReleaseInput): Promise<boolean>;
  abstract updateLeased(input: WorkflowLeasedUpdateInput): Promise<WorkflowRunRecord | undefined>;
}
