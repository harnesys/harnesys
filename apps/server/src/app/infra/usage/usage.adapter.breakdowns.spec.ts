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

describe('UsageAdapter purpose and kind breakdowns', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-usage-breakdown-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const adapter = new UsageAdapter(provider, new FakeUsers(), new FakeMemberships());
  const orgId = 'org-breakdown';

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('includes background calls and exposes purpose and kind totals', async () => {
    await adapter.record(orgId, {
      id: 'breakdown-chat',
      ts: '2026-10-21T10:00:00.000Z',
      runId: 'run-1',
      model: 'chat-model',
      inputTokens: 100,
      outputTokens: 20,
      kind: 'chat',
      purpose: 'run.chat',
      costUsd: 1,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'breakdown-memory',
      ts: '2026-10-21T03:00:00.000Z',
      runId: null,
      model: 'chat-model',
      inputTokens: 40,
      outputTokens: 10,
      kind: 'chat',
      purpose: 'memory.consolidate',
      costUsd: 0.4,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'breakdown-embed',
      ts: '2026-10-21T03:05:00.000Z',
      runId: null,
      model: 'embed-model',
      inputTokens: 200,
      outputTokens: 0,
      kind: 'embed',
      purpose: 'memory.embed',
      costUsd: 0.02,
      pricingSource: 'catalog',
    });

    const report = await adapter.report(orgId, {
      orgId,
      groupBy: 'purpose',
      from: '2026-10-21T00:00:00.000Z',
      to: '2026-10-22T00:00:00.000Z',
    });

    expect(report.totals.calls).toBe(3);
    expect(report.rows.map((row) => row.key)).toEqual([
      'run.chat',
      'memory.consolidate',
      'memory.embed',
    ]);
    expect(report.byPurpose.find((row) => row.key === 'memory.consolidate')?.costUsd).toBe(0.4);
    expect(report.byKind.find((row) => row.key === 'embed')?.costUsd).toBe(0.02);
    expect(report.byKind.find((row) => row.key === 'chat')?.calls).toBe(2);
  });

  test('searches runs and reports filtered totals', async () => {
    const range = {
      orgId,
      from: '2026-10-21T00:00:00.000Z',
      to: '2026-10-22T00:00:00.000Z',
    };
    const matched = await adapter.runsReport(orgId, { ...range, q: 'chat-model' });
    expect(matched.rows).toHaveLength(1);
    expect(matched.rowsTotal).toBe(1);
    expect(matched.rows[0]?.model).toBe('chat-model');

    const missed = await adapter.runsReport(orgId, { ...range, q: 'nothing-matches' });
    expect(missed.rows).toEqual([]);
    expect(missed.rowsTotal).toBe(0);
    expect(missed.totals.calls).toBe(0);
  });
});
