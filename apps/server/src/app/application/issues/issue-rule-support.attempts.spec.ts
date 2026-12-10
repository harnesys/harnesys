import { describe, expect, test } from 'bun:test';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { IssueBoardStatusAttemptsRow } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { engineAttempts } from './issue-rule-support.ts';

class FakeIssueExecutionJournal extends IssueExecutionJournalPort {
  constructor(
    private readonly snapshot: { status: number; assignee: number; byRule: Record<string, number> },
  ) {
    super();
  }

  settleByRunId(): Promise<IssueExecution | null> {
    throw new Error('not used');
  }

  async listByIssue(): Promise<IssueExecution[]> {
    return [];
  }

  async listByIssues(): Promise<IssueExecution[]> {
    return [];
  }

  async findLatestSettled(): Promise<IssueExecution | null> {
    return null;
  }

  async getAttemptsSnapshot(
    orgId: string,
    issueId: string,
    statusKey: string,
    assigneeAgentId: string | null,
  ): Promise<{ status: number; assignee: number; byRule: Record<string, number> }> {
    this.calls.push({ orgId, issueId, statusKey, assigneeAgentId });
    return this.snapshot;
  }

  readonly calls: Array<{
    orgId: string;
    issueId: string;
    statusKey: string;
    assigneeAgentId: string | null;
  }> = [];

  listBoardStatusAttempts(): Promise<IssueBoardStatusAttemptsRow[]> {
    throw new Error('not used');
  }
}

describe('engineAttempts snapshot for rule context', () => {
  test('reads the attempts snapshot once with the given status and the assignee agent id', async () => {
    const journal = new FakeIssueExecutionJournal({
      status: 3,
      assignee: 2,
      byRule: { '77777777-7777-4777-8777-000000000001': 3 },
    });
    const attempts = await engineAttempts({
      journal,
      orgId: '22222222-2222-4222-8222-000000000001',
      issue: {
        id: '11111111-1111-4111-8111-000000000001',
        statusKey: 'in_progress',
        assigneeAgentId: '88888888-8888-4888-8888-000000000001',
      },
    });
    expect(attempts).toEqual({
      status: 3,
      assignee: 2,
      byRule: { '77777777-7777-4777-8777-000000000001': 3 },
    });
    expect(journal.calls).toHaveLength(1);
    expect(journal.calls[0]).toEqual({
      orgId: '22222222-2222-4222-8222-000000000001',
      issueId: '11111111-1111-4111-8111-000000000001',
      statusKey: 'in_progress',
      assigneeAgentId: '88888888-8888-4888-8888-000000000001',
    });
  });

  test('unassigned issues pass null assignee and an entered status overrides the current one', async () => {
    const journal = new FakeIssueExecutionJournal({ status: 0, assignee: 0, byRule: {} });
    const attempts = await engineAttempts({
      journal,
      orgId: '22222222-2222-4222-8222-000000000001',
      issue: {
        id: '11111111-1111-4111-8111-000000000001',
        statusKey: 'backlog',
        assigneeAgentId: null,
      },
      statusKey: 'review',
    });
    expect(attempts).toEqual({ status: 0, assignee: 0, byRule: {} });
    expect(journal.calls[0]?.statusKey).toBe('review');
    expect(journal.calls[0]?.assigneeAgentId).toBeNull();
  });
});
