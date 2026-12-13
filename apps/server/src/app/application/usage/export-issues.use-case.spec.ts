import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import {
  bindOrgTransactions,
  orgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { IssueBoardRepositoryAdapter } from '../../infra/issues/board-repository.adapter.ts';
import { createTestLayout } from '../../infra/issues/board-repository.test-layout.ts';
import { IssueAttachmentRepositoryAdapter } from '../../infra/issues/issue-attachment-repository.adapter.ts';
import { IssueCommentRepositoryAdapter } from '../../infra/issues/issue-comment-repository.adapter.ts';
import { IssueRepositoryAdapter } from '../../infra/issues/issue-repository.adapter.ts';
import { IssueExecutionJournalAdapter } from '../../infra/org-sqlite/issue-execution-journal.adapter.ts';
import { issueAttachmentsTable } from '../../infra/org-sqlite/schema/issue-attachments.ts';
import { issueBoardsTable } from '../../infra/org-sqlite/schema/issue-boards.ts';
import { issueCommentsTable } from '../../infra/org-sqlite/schema/issue-comments.ts';
import { issuesTable } from '../../infra/org-sqlite/schema/issues.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { UsageAdapter } from '../../infra/usage/usage.adapter.ts';
import { ExportIssuesUseCase } from './export-issues.use-case.ts';

class FakeUsers extends UserRepository {
  async insert(): Promise<void> {}
  async findByLogin(): Promise<null> {
    return null;
  }
  async findById(): Promise<null> {
    return null;
  }
  async updatePasswordHash(): Promise<void> {}
  async updateProfile(): Promise<void> {}
  async count(): Promise<number> {
    return 0;
  }
  async upsertSync(): Promise<void> {}
}

class FakeMemberships extends MembershipRepository {
  async upsert(): Promise<void> {}
  async upsertSync(): Promise<void> {}
  async findByUserAndOrg(): Promise<null> {
    return null;
  }
  async listByUser(): Promise<never[]> {
    return [];
  }
  async listByOrg(): Promise<never[]> {
    return [];
  }
  async remove(): Promise<void> {}
}

const orgId = 'org-export';
const window = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-31T23:59:59.999Z' };
const at = (hour: number) => `2026-12-01T0${hour}:00:00.000Z`;

describe('ExportIssuesUseCase pagination and window bounding', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-issue-export-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const usage = new UsageAdapter(provider, new FakeUsers(), new FakeMemberships());
  let useCase: ExportIssuesUseCase;
  let journal: IssueExecutionJournalAdapter;

  beforeAll(async () => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    journal = new IssueExecutionJournalAdapter(provider);
    useCase = new ExportIssuesUseCase(
      new IssueRepositoryAdapter(provider, orgTransactions()),
      new IssueBoardRepositoryAdapter(provider, orgTransactions()),
      new IssueCommentRepositoryAdapter(provider),
      new IssueAttachmentRepositoryAdapter(provider),
      journal,
      usage,
    );
    const session = await provider.openOrg(orgId);
    const issue = (id: string, boardId: string, createdAt: string, statusKey: string) =>
      session.db
        .insert(issuesTable)
        .values({
          id,
          orgId,
          boardId,
          title: `Issue ${id}`,
          statusKey,
          createdAt,
          updatedAt: createdAt,
        })
        .run();
    session.db
      .insert(issueBoardsTable)
      .values({ id: 'board-1', orgId, name: 'Board', createdAt: at(1), updatedAt: at(1) })
      .run();
    session.db
      .insert(issueBoardsTable)
      .values({ id: 'board-2', orgId, name: 'Other', createdAt: at(1), updatedAt: at(1) })
      .run();
    issue('issue-in-1', 'board-1', at(1), 'todo');
    issue('issue-in-2', 'board-1', at(2), 'todo');
    issue('issue-status', 'board-1', at(3), 'doing');
    issue('issue-old', 'board-1', '2026-11-20T00:00:00.000Z', 'todo');
    issue('issue-other', 'board-2', at(1), 'todo');
    session.db
      .insert(issueCommentsTable)
      .values({
        id: 'comment-1',
        orgId,
        issueId: 'issue-in-1',
        authorType: 'human',
        body: 'go',
        createdAt: at(1),
      })
      .run();
    session.db
      .insert(issueAttachmentsTable)
      .values({
        id: 'attachment-1',
        orgId,
        issueId: 'issue-in-1',
        kind: 'file',
        name: 'log.txt',
        sizeBytes: 12,
        createdAt: at(1),
      })
      .run();
    session.sqlite.exec(`
      INSERT INTO issue_executions
        (id, org_id, issue_id, run_id, agent_id, correlation_id, state, requested_status, outcome, verdict, stop_reason, settled_at, created_at, updated_at)
      VALUES
        ('exec-1', '${orgId}', 'issue-in-1', 'run-1', 'agent-1', 'corr-1', 'released', 'todo', 'completed', 'approved', 'normal stop', '${at(2)}', '${at(1)}', '${at(2)}'),
        ('exec-2', '${orgId}', 'issue-in-1', 'run-2', 'agent-1', 'corr-2', 'active', 'todo', NULL, NULL, NULL, NULL, '${at(1)}', '${at(1)}'),
        ('exec-3', '${orgId}', 'issue-in-2', NULL, 'agent-2', 'corr-3', 'reserved', 'todo', NULL, NULL, NULL, NULL, '${at(2)}', '${at(2)}');
    `);
    await usage.record(orgId, {
      id: 'usage-run1-a',
      ts: at(1),
      agentId: 'agent-1',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 2,
      pricingSource: 'catalog',
    });
    await usage.record(orgId, {
      id: 'usage-run1-b',
      ts: at(1),
      agentId: 'agent-1',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 1,
      pricingSource: 'catalog',
    });
    await usage.record(orgId, {
      id: 'usage-run2-a',
      ts: at(1),
      agentId: 'agent-1',
      runId: 'run-2',
      model: 'model-1',
      inputTokens: 4,
      outputTokens: 2,
      costUsd: 0.5,
      pricingSource: 'catalog',
    });
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('bounds the export to the board and the window and reports rowsTotal', async () => {
    const report = await useCase.execute({ orgId, boardId: 'board-1', ...window });
    expect(report.rowsTotal).toBe(3);
    expect(report.items.map((item) => item.issueId)).toEqual([
      'issue-in-1',
      'issue-in-2',
      'issue-status',
    ]);
    expect(report.from).toBe(window.from);
    expect(report.to).toBe(window.to);
  });

  test('pages through the window without fetching unbounded', async () => {
    const page1 = await useCase.execute({ orgId, boardId: 'board-1', ...window, limit: 2 });
    expect(page1.items.map((item) => item.issueId)).toEqual(['issue-in-1', 'issue-in-2']);
    expect(page1.rowsTotal).toBe(3);
    const page2 = await useCase.execute({
      orgId,
      boardId: 'board-1',
      ...window,
      limit: 2,
      offset: 2,
    });
    expect(page2.items.map((item) => item.issueId)).toEqual(['issue-status']);
    const beyond = await useCase.execute({
      orgId,
      boardId: 'board-1',
      ...window,
      limit: 2,
      offset: 100,
    });
    expect(beyond.items).toEqual([]);
    expect(beyond.rowsTotal).toBe(3);
  });

  test('statusKey narrows the export', async () => {
    const report = await useCase.execute({
      orgId,
      boardId: 'board-1',
      ...window,
      statusKey: 'todo',
    });
    expect(report.rowsTotal).toBe(2);
    expect(report.items.every((item) => item.statusKey === 'todo')).toBe(true);
  });

  test('carries comments, attachments, runs with outcome/stopReason and per-run costs', async () => {
    const report = await useCase.execute({ orgId, boardId: 'board-1', ...window, limit: 1 });
    const issue = report.items[0];
    expect(issue?.issueId).toBe('issue-in-1');
    expect(issue?.comments).toHaveLength(1);
    expect(issue?.attachments).toHaveLength(1);
    expect(issue?.runs).toHaveLength(2);
    expect(issue?.runs[0]).toMatchObject({
      runId: 'run-1',
      requestedStatus: 'todo',
      outcome: 'completed',
      verdict: 'approved',
      stopReason: 'normal stop',
      settledAt: at(2),
      costUsd: 3,
    });
    expect(issue?.runs[1]).toMatchObject({
      runId: 'run-2',
      outcome: null,
      verdict: null,
      costUsd: 0.5,
    });
    expect(issue?.costUsd).toBe(3.5);
    const second = await useCase.execute({
      orgId,
      boardId: 'board-1',
      ...window,
      limit: 1,
      offset: 1,
    });
    expect(second.items[0]?.runs).toHaveLength(1);
    expect(second.items[0]?.runs[0]).toMatchObject({ runId: null, costUsd: 0 });
    expect(second.items[0]?.costUsd).toBe(0);
  });

  test('batches the page journal read and per-run costs instead of one journal query per issue', async () => {
    const batch = journal.listByIssues.bind(journal);
    const single = journal.listByIssue.bind(journal);
    let batchCalls = 0;
    let singleCalls = 0;
    journal.listByIssues = async (org, issueIds) => {
      batchCalls += 1;
      return await batch(org, issueIds);
    };
    journal.listByIssue = async (org, issueId) => {
      singleCalls += 1;
      return await single(org, issueId);
    };
    try {
      const report = await useCase.execute({ orgId, boardId: 'board-1', ...window, limit: 2 });
      expect(report.items).toHaveLength(2);
      expect(report.items[0]?.runs[0]).toMatchObject({ runId: 'run-1', costUsd: 3 });
    } finally {
      journal.listByIssues = batch;
      journal.listByIssue = single;
    }
    expect(batchCalls).toBe(1);
    expect(singleCalls).toBe(0);
  });

  test('rejects an unknown board instead of returning an empty export', async () => {
    await expect(useCase.execute({ orgId, boardId: 'board-missing', ...window })).rejects.toThrow(
      'Issue board not found: board-missing',
    );
  });
});
