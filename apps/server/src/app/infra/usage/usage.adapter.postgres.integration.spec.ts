import { afterAll, describe, expect, test } from 'bun:test';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { UsageAdapter } from './usage.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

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

const users = new FakeUsers();
const memberships = new FakeMemberships();

describePostgres('UsageAdapter on Postgres', () => {
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const adapter = new UsageAdapter(provider, users, memberships);
  const createdOrgIds: string[] = [];

  function orgId(label: string): string {
    const id = uniqueId(`p4-usage-${label}`);
    createdOrgIds.push(id);
    return id;
  }

  afterAll(async () => {
    const first = createdOrgIds[0];
    if (first !== undefined) {
      const session = await provider.openOrg(first);
      await session.kysely.deleteFrom('usage').where('org_id', 'in', createdOrgIds).execute();
      await session.kysely
        .deleteFrom('budget_marks')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('price_overrides')
        .where('org_id', 'in', createdOrgIds)
        .execute();
    }
    await provider.onModuleDestroy();
  });

  test('the same usage id in two orgs does not leak into sums or reports', async () => {
    const orgA = orgId('isolation-a');
    const orgB = orgId('isolation-b');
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
    await adapter.record(orgA, shared);
    await adapter.record(orgB, { ...shared, costUsd: 7 });

    expect(await adapter.sumRunTokens(orgA, 'run-1')).toBe(15);
    expect(await adapter.sumCostUsdByRunIds(orgA, ['run-1'])).toBe(1);
    expect(await adapter.sumCostUsdByRunIds(orgB, ['run-1'])).toBe(7);
    expect(
      await adapter.sumAgentDayCostUsd(
        orgA,
        'agent-1',
        '2026-10-21T00:00:00.000Z',
        '2026-10-22T00:00:00.000Z',
      ),
    ).toBe(1);
    const report = await adapter.report(orgA, {
      orgId: orgA,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
      timezone: 'UTC',
    });
    expect(report.rows).toHaveLength(1);
    expect(report.totals.costUsd).toBe(1);
  });

  test('the same model price override in two orgs stays isolated', async () => {
    const orgA = orgId('price-a');
    const orgB = orgId('price-b');
    await adapter.setPriceOverride(orgA, 'model-1', { inputPer1M: 1, outputPer1M: 2 });
    await adapter.setPriceOverride(orgB, 'model-1', { inputPer1M: 3, outputPer1M: 4 });
    await adapter.setPriceOverride(orgA, 'model-1', { inputPer1M: 5, outputPer1M: 6 });

    expect(await adapter.getPriceOverride(orgA, 'model-1')).toEqual({
      modelId: 'model-1',
      inputPer1M: 5,
      outputPer1M: 6,
    });
    expect(await adapter.getPriceOverride(orgB, 'model-1')).toEqual({
      modelId: 'model-1',
      inputPer1M: 3,
      outputPer1M: 4,
    });
    expect(await adapter.listPriceOverrides(orgA)).toHaveLength(1);
    expect(await adapter.deletePriceOverride(orgB, 'model-1')).toBe(true);
    expect(await adapter.getPriceOverride(orgA, 'model-1')).not.toBeNull();
  });

  test('report grouping follows the provided timezone offset', async () => {
    const org = orgId('grouping');
    await adapter.record(org, {
      id: 'g1',
      ts: '2026-10-21T23:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 1,
      pricingSource: 'catalog',
    });
    const utc = await adapter.report(org, {
      orgId: org,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
      timezone: 'UTC',
    });
    expect(utc.rows.map((row) => row.key)).toEqual(['2026-10-21']);
    const moscow = await adapter.report(org, {
      orgId: org,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
      timezone: 'Europe/Moscow',
    });
    expect(moscow.rows.map((row) => row.key)).toEqual(['2026-10-22']);
  });

  test('runs report aggregates and totals stay org scoped', async () => {
    const org = orgId('runs');
    await adapter.record(org, {
      id: 'r1',
      ts: '2026-10-20T10:00:00.000Z',
      agentId: 'agent-1',
      runId: 'run-1',
      model: 'model-1',
      inputTokens: 100,
      outputTokens: 20,
      costUsd: 1,
      pricingSource: 'catalog',
    });
    const report = await adapter.runsReport(org, {
      orgId: org,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
    });
    expect(report.rows).toHaveLength(1);
    expect(report.totals).toEqual({
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      uncachedInputTokens: 100,
      cachedInputTokens: 0,
      totalTokens: 120,
      costUsd: 1,
      calls: 1,
      runs: 1,
    });
  });
});
