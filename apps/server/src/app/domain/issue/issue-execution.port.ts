import type { IssueExecution, IssueExecutionState } from './issue-execution.ts';

export interface ReserveIssueExecutionInput {
  id: string;
  orgId: string;
  issueId: string;
  agentId: string;
  correlationId: string;
  requestedStatus: string;
  ruleId?: string | null;
  profileId?: string | null;
  worktreeId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export abstract class IssueExecutionPort {
  abstract findById(orgId: string, id: string): Promise<IssueExecution | null>;
  abstract findActiveByIssue(orgId: string, issueId: string): Promise<IssueExecution | null>;
  abstract findByCorrelationId(
    orgId: string,
    correlationId: string,
  ): Promise<IssueExecution | null>;
  abstract findByRunId(orgId: string, runId: string): Promise<IssueExecution | null>;
  abstract findLatestByIssue(orgId: string, issueId: string): Promise<IssueExecution | null>;
  abstract listActive(orgId: string): Promise<IssueExecution[]>;
  abstract reserve(input: ReserveIssueExecutionInput): Promise<IssueExecution>;
  abstract setWorktree(
    orgId: string,
    id: string,
    worktreeId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null>;
  abstract activate(
    orgId: string,
    id: string,
    runId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null>;
  abstract setState(
    orgId: string,
    id: string,
    state: IssueExecutionState,
    updatedAt: string,
  ): Promise<IssueExecution | null>;
  abstract setVerdict(
    orgId: string,
    id: string,
    verdict: string,
    updatedAt: string,
  ): Promise<IssueExecution | null>;
  abstract release(orgId: string, id: string, updatedAt: string): Promise<IssueExecution | null>;
  abstract releaseByRunId(
    orgId: string,
    runId: string,
    updatedAt: string,
  ): Promise<IssueExecution | null>;
}
