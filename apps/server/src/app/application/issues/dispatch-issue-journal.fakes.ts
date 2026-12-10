import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type {
  IssueAttemptsSnapshot,
  IssueBoardStatusAttemptsRow,
} from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';

export class MemoryIssueExecutionJournal extends IssueExecutionJournalPort {
  constructor(private readonly rows: IssueExecution[] = []) {
    super();
  }

  settleByRunId(): never {
    throw new Error('not used');
  }

  async listByIssue(orgId: string, issueId: string): Promise<IssueExecution[]> {
    return this.rows
      .filter((row) => row.orgId === orgId && row.issueId === issueId)
      .map((row) => ({ ...row }));
  }

  async listByIssues(orgId: string, issueIds: readonly string[]): Promise<IssueExecution[]> {
    return this.rows
      .filter((row) => row.orgId === orgId && issueIds.includes(row.issueId))
      .map((row) => ({ ...row }));
  }

  async findLatestSettled(orgId: string, issueId: string): Promise<IssueExecution | null> {
    const settled = this.rows.filter(
      (row) => row.orgId === orgId && row.issueId === issueId && row.outcome != null,
    );
    const latest = settled.at(-1);
    return latest ? { ...latest } : null;
  }

  async getAttemptsSnapshot(
    orgId: string,
    issueId: string,
    statusKey: string,
    assigneeAgentId: string | null,
  ): Promise<IssueAttemptsSnapshot> {
    const terminal = this.rows.filter(
      (row) =>
        row.orgId === orgId &&
        row.issueId === issueId &&
        row.requestedStatus === statusKey &&
        row.outcome != null,
    );
    const byRule: Record<string, number> = {};
    for (const row of terminal) {
      if (row.ruleId === null) {
        continue;
      }
      byRule[row.ruleId] = (byRule[row.ruleId] ?? 0) + 1;
    }
    return {
      status: terminal.length,
      assignee:
        assigneeAgentId === null
          ? 0
          : terminal.filter((row) => row.agentId === assigneeAgentId).length,
      byRule,
    };
  }

  listBoardStatusAttempts(): Promise<IssueBoardStatusAttemptsRow[]> {
    throw new Error('not used');
  }
}
