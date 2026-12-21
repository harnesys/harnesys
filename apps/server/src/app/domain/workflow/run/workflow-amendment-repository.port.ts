import type { WorkflowAmendmentRecord } from './workflow-run.ts';

export abstract class WorkflowAmendmentRepositoryPort {
  abstract find(orgId: string, amendmentId: string): Promise<WorkflowAmendmentRecord | undefined>;
  abstract listByRun(orgId: string, runId: string): Promise<WorkflowAmendmentRecord[]>;
  abstract insert(
    amendment: WorkflowAmendmentRecord,
    orgId?: string,
  ): Promise<WorkflowAmendmentRecord>;
}
