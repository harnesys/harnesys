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
import { issueExecutionsTable } from '../org-sqlite/schema/issue-executions.ts';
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

function adapterAt(home: string): UsageAdapter {
  return new UsageAdapter(
    new SqlitePersistenceProvider(createTestLayout(home)),
    new FakeUsers(),
    new FakeMemberships(),
  );
}

function bindTransactionsAt(home: string): void {
  bindOrgTransactions(
    new OrgTransactionStore(
      new SqlitePersistenceProvider(createTestLayout(home)),
      new RecordingLogger(),
    ),
  );
}

describe('UsageAdapter org isolation on SQLite', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-usage-orgs-'));
  const adapter = adapterAt(home);

  beforeAll(() => {
    bindTransactionsAt(home);
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('the same usage id in two orgs does not leak into sums or reports', async () => {
    const shared = {
      id: 'shared-usage',
      ts: '2026-10-21T10:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 1,
      pricingSource: 'catalog',
    };
    await adapter.record('org-a', shared);
    await adapter.record('org-b', { ...shared, costUsd: 7 });
    await adapter.setPriceOverride('org-a', 'model-1', { inputPer1M: 1, outputPer1M: 2 });
    await adapter.setPriceOverride('org-b', 'model-1', { inputPer1M: 3, outputPer1M: 4 });

    expect(await adapter.sumRunTokens('org-a', 'run-1')).toBe(15);
    expect(await adapter.sumRunTokens('org-b', 'run-1')).toBe(15);
    expect(await adapter.sumCostUsdByRunIds('org-a', ['run-1'])).toBe(1);
    expect(await adapter.sumCostUsdByRunIds('org-b', ['run-1'])).toBe(7);
    const reportA = await adapter.report('org-a', {
      orgId: 'org-a',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
      timezone: 'UTC',
    });
    expect(reportA.totals.costUsd).toBe(1);
    expect((await adapter.getPriceOverride('org-a', 'model-1'))?.inputPer1M).toBe(1);
    expect((await adapter.getPriceOverride('org-b', 'model-1'))?.inputPer1M).toBe(3);
  });
});

describe('UsageAdapter summary', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-usage-summary-'));
  const adapter = adapterAt(home);
  const orgId = 'org-1';

  beforeAll(() => {
    bindTransactionsAt(home);
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('groups by model, sorts by cost, and applies the since filter', async () => {
    await adapter.record(orgId, {
      id: 'sum-1',
      ts: '2026-10-20T10:00:00.000Z',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 1,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'sum-2',
      ts: '2026-10-21T10:00:00.000Z',
      runId: 'run-1',
      model: 'model-2',
      inputTokens: 50,
      outputTokens: 10,
      costUsd: 3,
      pricingSource: 'manual',
    });
    const summary = await adapter.summary(orgId, {});
    expect(summary.byModel.map((row) => row.model)).toEqual(['model-2', 'model-1']);
    expect(summary.costUsd).toBe(4);
    const since = await adapter.summary(orgId, { since: '2026-10-21T00:00:00.000Z' });
    expect(since.byModel).toEqual([
      { model: 'model-2', inputTokens: 50, outputTokens: 10, costUsd: 3 },
    ]);
  });

  test('reports purpose per run and skips run-less calls', async () => {
    await adapter.record(orgId, {
      id: 'rr-guard',
      ts: '2026-10-21T12:00:00.000Z',
      runId: null,
      model: 'model-1',
      inputTokens: 5,
      outputTokens: 0,
      kind: 'decision',
      purpose: 'guard.tool_output',
      costUsd: 0.1,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'rr-chat',
      ts: '2026-10-21T12:05:00.000Z',
      runId: 'run-9',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      kind: 'chat',
      purpose: 'run.chat',
      costUsd: 0.2,
      pricingSource: 'catalog',
    });
    const report = await adapter.runsReport(orgId, {
      orgId,
      from: '2026-10-21T00:00:00.000Z',
      to: '2026-10-22T00:00:00.000Z',
    });
    expect(report.rows.some((row) => row.purpose === 'guard.tool_output')).toBe(false);
    expect(report.rows.find((row) => row.runId === 'run-9')?.purpose).toBe('run.chat');
  });
});

describe('UsageAdapter issues report', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-usage-issues-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const adapter = new UsageAdapter(provider, new FakeUsers(), new FakeMemberships());
  const orgId = 'org-issues';

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('joins usage rows to the issue through the execution', async () => {
    const session = await provider.openOrg(orgId);
    const now = '2026-10-21T10:00:00.000Z';
    session.db
      .insert(issueBoardsTable)
      .values({
        id: 'board-1',
        orgId,
        name: 'Board',
        createdAt: now,
        updatedAt: now,
      })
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
      .insert(issueExecutionsTable)
      .values({
        id: 'exec-1',
        orgId,
        issueId: 'issue-1',
        runId: 'run-1',
        agentId: 'agent-1',
        correlationId: 'corr-1',
        state: 'running',
        requestedStatus: 'todo',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    await adapter.record(orgId, {
      id: 'issue-usage-1',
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
      id: 'issue-usage-2',
      ts: '2026-10-21T12:00:00.000Z',
      agentId: 'agent-2',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 1,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'orphan-usage',
      ts: '2026-10-21T13:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-2',
      model: 'model-1',
      inputTokens: 1,
      outputTokens: 1,
      costUsd: 9,
      pricingSource: 'catalog',
    });
    const report = await adapter.issuesReport(orgId, {
      orgId,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
    });
    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({
      issueId: 'issue-1',
      title: 'Ship it',
      statusKey: 'todo',
      agents: ['agent-1', 'agent-2'],
      inputTokens: 110,
      outputTokens: 25,
      costUsd: 3,
      runs: 1,
    });
    expect(report.totals).toEqual({
      inputTokens: 110,
      outputTokens: 25,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      uncachedInputTokens: 110,
      cachedInputTokens: 0,
      totalTokens: 135,
      costUsd: 3,
      calls: 2,
      runs: 1,
    });
  });
});
