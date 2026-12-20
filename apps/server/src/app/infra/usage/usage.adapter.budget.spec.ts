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

describe('UsageAdapter guard budget', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-usage-guard-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const adapter = new UsageAdapter(provider, new FakeUsers(), new FakeMemberships());
  const orgId = 'org-guard';

  beforeAll(() => {
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  });

  afterAll(() => {
    unbindOrgTransactions();
    rmSync(home, { recursive: true, force: true });
  });

  test('run-less guard calls are stored but stay out of the agent daily budget', async () => {
    await adapter.record(orgId, {
      id: 'u-chat',
      ts: '2026-10-21T09:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 0.5,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'u-guard',
      ts: '2026-10-21T12:00:00.000Z',
      agentId: 'agent-1',
      runId: null,
      model: 'model-1',
      inputTokens: 6,
      outputTokens: 0,
      kind: 'decision',
      purpose: 'guard.tool_output',
      costUsd: 3,
      pricingSource: 'catalog',
    });

    const spent = await adapter.sumAgentDayCostUsd(
      orgId,
      'agent-1',
      '2026-10-21T00:00:00.000Z',
      '2026-10-22T00:00:00.000Z',
    );
    expect(spent).toBe(0.5);

    const report = await adapter.runsReport(orgId, {
      orgId,
      from: '2026-10-21T00:00:00.000Z',
      to: '2026-10-22T00:00:00.000Z',
    });
    expect(report.rows.map((row) => row.runId)).toEqual(['run-1']);
  });

  test('sumOrgDayCostUsd sums all org usage except guard calls', async () => {
    await adapter.record(orgId, {
      id: 'u-org-a',
      ts: '2026-10-22T09:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-2',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 1.25,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'u-org-b',
      ts: '2026-10-22T10:00:00.000Z',
      agentId: 'agent-2',
      runId: 'run-3',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 2.5,
      pricingSource: 'catalog',
    });
    await adapter.record(orgId, {
      id: 'u-org-guard',
      ts: '2026-10-22T11:00:00.000Z',
      agentId: 'agent-1',
      runId: null,
      model: 'model-1',
      inputTokens: 1,
      outputTokens: 0,
      kind: 'decision',
      purpose: 'guard.tool_output',
      costUsd: 9,
      pricingSource: 'catalog',
    });
    const spent = await adapter.sumOrgDayCostUsd(
      orgId,
      '2026-10-22T00:00:00.000Z',
      '2026-10-23T00:00:00.000Z',
    );
    expect(spent).toBeCloseTo(3.75);
  });
});
