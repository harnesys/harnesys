import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { issueBoardsTable } from '../org-sqlite/schema/issue-boards.ts';
import { issuesTable } from '../org-sqlite/schema/issues.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { UsageAdapter } from './usage.adapter.ts';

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
  async listByOrg(): Promise<never[]> {
    return [];
  }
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

const orgId = 'org-groups';
const now = '2026-10-21T10:00:00.000Z';

describe('UsageAdapter grouped reports (issue / run)', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-usage-groups-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const adapter = new UsageAdapter(provider, new FakeUsers(), new FakeMemberships());

  beforeAll(async () => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    const session = await provider.openOrg(orgId);
    session.db
      .insert(issueBoardsTable)
      .values({ id: 'board-1', orgId, name: 'Board', createdAt: now, updatedAt: now })
      .run();
    session.db
      .insert(issuesTable)
      .values({
        id: 'issue-1',
        orgId,
        boardId: 'board-1',
        title: 'Ship it',
        statusKey: 'todo',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    session.db
      .insert(issuesTable)
      .values({
        id: 'issue-2',
        orgId,
        boardId: 'board-1',
        title: 'Follow up',
        statusKey: 'doing',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    session.sqlite.exec(`
      INSERT INTO threads (id, org_id, title, created_at, updated_at)
      VALUES ('thread-1', '${orgId}', 'Thread', '${now}', '${now}');
    `);
    session.sqlite.exec(`
      INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, on_node_id, created_at, updated_at)
      VALUES
        ('run-1', '${orgId}', 'thread-1', NULL, 'agent-1', 'completed', 'node-7', '${now}', '${now}'),
        ('run-2', '${orgId}', 'thread-1', NULL, 'agent-2', 'running', NULL, '${now}', '${now}');
    `);
    session.sqlite.exec(`
      INSERT INTO issue_executions
        (id, org_id, issue_id, run_id, agent_id, correlation_id, state, requested_status, outcome, stop_reason, settled_at, created_at, updated_at)
      VALUES
        ('exec-1', '${orgId}', 'issue-1', 'run-1', 'agent-1', 'corr-1', 'released', 'todo', 'completed', 'normal stop', '${now}', '${now}', '${now}'),
        ('exec-2', '${orgId}', 'issue-2', 'run-2', 'agent-2', 'corr-2', 'active', 'doing', NULL, NULL, NULL, '${now}', '${now}');
    `);
    await adapter.record(orgId, {
      id: 'usage-run1-a',
      ts: '2026-10-21T11:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 2,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'usage-run1-b',
      ts: '2026-10-21T12:00:00.000Z',
      agentId: 'agent-2',
      runId: 'run-1',
      model: 'model-2',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 1,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'usage-run2-a',
      ts: '2026-10-21T13:00:00.000Z',
      agentId: 'agent-2',
      runId: 'run-2',
      model: 'model-1',
      inputTokens: 4,
      outputTokens: 2,
      costUsd: 0.5,
      pricingSource: 'none',
    });
    await adapter.record(orgId, {
      id: 'usage-orphan',
      ts: '2026-10-21T14:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-orphan',
      model: 'model-1',
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 9,
      pricingSource: 'catalog',
    });
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('run grouping puts statusKey/nodeId/outcome/stopReason on run rows without double counting', async () => {
    const report = await adapter.report(orgId, {
      orgId,
      groupBy: 'run',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
    });
    const byRun = new Map(report.rows.map((row) => [row.key, row]));
    expect(report.rows).toHaveLength(3);
    expect(byRun.get('run-1')).toMatchObject({
      statusKey: 'todo',
      nodeId: 'node-7',
      outcome: 'completed',
      stopReason: 'normal stop',
      inputTokens: 110,
      outputTokens: 25,
      costUsd: 3,
      calls: 2,
      runs: 1,
      label: null,
    });
    expect(byRun.get('run-2')).toMatchObject({
      statusKey: 'doing',
      nodeId: null,
      outcome: null,
      stopReason: null,
      costUsd: 0.5,
    });
    expect(byRun.get('run-orphan')).toMatchObject({
      statusKey: null,
      nodeId: null,
      outcome: null,
      stopReason: null,
      costUsd: 9,
    });
    expect(report.totals.costUsd).toBe(12.5);
    expect(report.range.groupBy).toBe('run');
  });

  test('issue grouping aggregates per issue with the title as label and drops unlinked runs', async () => {
    const report = await adapter.report(orgId, {
      orgId,
      groupBy: 'issue',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
    });
    const byIssue = new Map(report.rows.map((row) => [row.key, row]));
    expect(report.rows).toHaveLength(2);
    expect(byIssue.get('issue-1')).toMatchObject({
      label: 'Ship it',
      inputTokens: 110,
      costUsd: 3,
      runs: 1,
    });
    expect(byIssue.get('issue-2')).toMatchObject({
      label: 'Follow up',
      costUsd: 0.5,
      runs: 1,
    });
    expect(byIssue.has('run-orphan')).toBe(false);
    expect(report.totals.costUsd).toBe(12.5);
    expect(report.range.groupBy).toBe('issue');
  });

  test('issue grouping counts usage of a run once even when the journal maps it to one issue', async () => {
    const report = await adapter.report(orgId, {
      orgId,
      groupBy: 'issue',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
      models: ['model-1'],
    });
    const byIssue = new Map(report.rows.map((row) => [row.key, row]));
    expect(byIssue.get('issue-1')).toMatchObject({ inputTokens: 100, costUsd: 2, calls: 1 });
    expect(report.totals.costUsd).toBe(11.5);
  });

  test('default day grouping is unchanged', async () => {
    const report = await adapter.report(orgId, {
      orgId,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
    });
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]?.key).toBe('2026-10-21');
    expect(report.rows[0]?.statusKey).toBeUndefined();
    expect(report.totals.costUsd).toBe(12.5);
    expect(report.range.groupBy).toBe('day');
  });

  test('runs report carries per-run status, outcome and execution details', async () => {
    const session = await provider.openOrg(orgId);
    session.sqlite.exec(`
      INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, stop_reason, on_node_id, created_at, updated_at)
      VALUES ('run-failed', '${orgId}', 'thread-1', NULL, 'agent-1', 'failed', 'exit 1', NULL, '${now}', '${now}');
    `);
    await adapter.record(orgId, {
      id: 'usage-run-failed',
      ts: '2026-10-21T15:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-failed',
      model: 'model-1',
      inputTokens: 5,
      outputTokens: 1,
      costUsd: 0.25,
      pricingSource: 'catalog',
    });
    const report = await adapter.runsReport(orgId, {
      orgId,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
    });
    const byKey = new Map(report.rows.map((row) => [`${row.runId}:${row.model}`, row]));
    expect(byKey.get('run-1:model-1')).toMatchObject({
      status: 'completed',
      statusKey: 'todo',
      nodeId: 'node-7',
      outcome: 'completed',
      stopReason: 'normal stop',
    });
    expect(byKey.get('run-2:model-1')).toMatchObject({
      status: 'running',
      statusKey: 'doing',
      nodeId: null,
      outcome: null,
      stopReason: null,
    });
    expect(byKey.get('run-failed:model-1')).toMatchObject({
      status: 'failed',
      statusKey: null,
      nodeId: null,
      outcome: 'failed',
      stopReason: 'exit 1',
    });
    expect(byKey.get('run-orphan:model-1')).toMatchObject({
      status: null,
      statusKey: null,
      nodeId: null,
      outcome: null,
      stopReason: null,
    });
  });
});
