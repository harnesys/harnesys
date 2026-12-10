import type { IssueRunOutcomeKind } from './issue-events.port.ts';
import type { IssueExecution } from './issue-execution.ts';

export interface SettleIssueExecutionInput {
  outcome: IssueRunOutcomeKind;
  stopReason: string | null;
  settledAt: string;
}

export interface IssueAttemptsSnapshot {
  status: number;
  assignee: number;
  byRule: Record<string, number>;
}

export interface IssueBoardStatusAttemptsRow {
  boardId: string;
  statusKey: string;
  attempts: number;
}

export abstract class IssueExecutionJournalPort {
  abstract settleByRunId(
    orgId: string,
    runId: string,
    input: SettleIssueExecutionInput,
  ): Promise<IssueExecution | null>;
  abstract listByIssue(orgId: string, issueId: string): Promise<IssueExecution[]>;
  abstract listByIssues(orgId: string, issueIds: readonly string[]): Promise<IssueExecution[]>;
  abstract findLatestSettled(orgId: string, issueId: string): Promise<IssueExecution | null>;
  abstract getAttemptsSnapshot(
    orgId: string,
    issueId: string,
    statusKey: string,
    assigneeAgentId: string | null,
  ): Promise<IssueAttemptsSnapshot>;
  abstract listBoardStatusAttempts(orgId: string): Promise<IssueBoardStatusAttemptsRow[]>;
}
