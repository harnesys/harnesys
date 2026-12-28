import type {
  IssueWorkflowRun,
  IssueWorkflowRunInsert,
  IssueWorkflowRunSettle,
} from './issue-workflow-run.ts';

/**
 * Repository for board/issue workflow runs (`issue_workflow_runs`).
 * Active gate rows are limited to one `(org_id, issue_id, step)` with status 'running'
 * by a partial unique index; the memory adapter enforces the same invariant.
 */
export abstract class IssueWorkflowRunRepositoryPort {
  abstract insert(rec: IssueWorkflowRunInsert): Promise<IssueWorkflowRun>;
  abstract settle(
    orgId: string,
    id: string,
    patch: IssueWorkflowRunSettle,
  ): Promise<IssueWorkflowRun | undefined>;
  abstract setMatchedRule(
    orgId: string,
    id: string,
    ruleId: string | null,
    updatedAt: string,
  ): Promise<void>;
  /** Marks a settled run as handled so recovery does not replay its branches. */
  abstract markHandled(orgId: string, id: string, updatedAt: string): Promise<void>;
  abstract findById(orgId: string, id: string): Promise<IssueWorkflowRun | undefined>;
  abstract findByRunId(orgId: string, runId: string): Promise<IssueWorkflowRun | undefined>;
  abstract findByIdempotencyKey(
    orgId: string,
    idempotencyKey: string,
  ): Promise<IssueWorkflowRun | undefined>;
  abstract listByIssue(orgId: string, issueId: string, limit?: number): Promise<IssueWorkflowRun[]>;
  abstract listActive(orgId: string, issueId: string): Promise<IssueWorkflowRun[]>;
  abstract listRunning(orgId: string): Promise<IssueWorkflowRun[]>;
  abstract listUnhandled(orgId: string, limit?: number): Promise<IssueWorkflowRun[]>;
  abstract latestGate(
    orgId: string,
    issueId: string,
    since: string,
    statusKey?: string,
    step?: string,
  ): Promise<IssueWorkflowRun | undefined>;
}
