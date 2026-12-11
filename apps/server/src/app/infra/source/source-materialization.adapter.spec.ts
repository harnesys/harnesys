import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import {
  type PersistenceHarness,
  postgresHarness,
  RUN_POSTGRES,
  removeOrgRows,
  sqliteHarness,
  tempHome,
} from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { SourceMaterializationAdapter } from './source-materialization.adapter.ts';
import { SourceRegistryAdapter } from './source-registry.adapter.ts';

const NOW = '2026-10-22T00:00:00.000Z';
const HOST_1 = '11111111-1111-4111-8111-000000000001';
const HOST_2 = '22222222-2222-4222-8222-000000000002';
const HOME = tempHome('source-materialization');

function sourceSuite(createHarness: () => PersistenceHarness): void {
  let harness: PersistenceHarness;
  let sources: SourceRegistryAdapter;
  let materializations: SourceMaterializationAdapter;
  const orgIds: string[] = [];

  function org(label: string): string {
    const id = harness.orgId(label);
    orgIds.push(id);
    return id;
  }

  async function seedSource(orgId: string, sourceId: string): Promise<void> {
    await sources.insert({
      id: sourceId,
      orgId,
      name: sourceId,
      distribution: { kind: 'host-bound', hostId: HOST_1 },
      uiVisibility: 'org',
      isDefault: false,
      createdAt: NOW,
      updatedAt: NOW,
    });
  }

  beforeAll(() => {
    harness = createHarness();
    bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
    sources = new SourceRegistryAdapter(
      harness.provider,
      { list: () => orgIds.map((orgId) => ({ orgId })) } as OrgMachineStore,
      new RecordingLogger(),
    );
    materializations = new SourceMaterializationAdapter(harness.provider);
  });

  afterAll(async () => {
    await removeOrgRows(harness.provider, orgIds);
    await harness.close();
    unbindOrgTransactions();
  });

  test('upserts, reads, lists and removes materializations', async () => {
    const orgId = org('materialization');
    await seedSource(orgId, 'src-1');
    await materializations.upsert({
      orgId,
      sourceId: 'src-1',
      hostId: HOST_1,
      origin: 'managed',
      localPath: '/srv/src-1',
      pathKey: '/srv/src-1',
      layoutVersion: 2,
      operationId: 'op-1',
      state: 'ready',
      revision: 3,
      updatedAt: NOW,
      lastConflictPaths: ['a.txt'],
      refreshRequired: true,
    });

    const found = await materializations.find(orgId, 'src-1', HOST_1);
    expect(found?.localPath).toBe('/srv/src-1');
    expect(found?.revision).toBe(3);
    expect(found?.lastConflictPaths).toEqual(['a.txt']);
    expect(found?.refreshRequired).toBe(true);

    await materializations.upsert({
      orgId,
      sourceId: 'src-1',
      hostId: HOST_1,
      origin: 'managed',
      localPath: '/stale',
      pathKey: '/stale',
      layoutVersion: 2,
      operationId: 'op-2',
      state: 'failed',
      revision: 2,
      updatedAt: NOW,
    });
    const afterStale = await materializations.find(orgId, 'src-1', HOST_1);
    expect(afterStale?.state).toBe('ready');
    expect(afterStale?.localPath).toBe('/srv/src-1');
    expect(afterStale?.lastConflictPaths).toEqual(['a.txt']);
    expect(afterStale?.refreshRequired).toBe(true);

    await materializations.upsert({
      orgId,
      sourceId: 'src-1',
      hostId: HOST_1,
      origin: 'managed',
      localPath: '/srv/src-1',
      pathKey: '/srv/src-1',
      layoutVersion: 2,
      operationId: 'op-1',
      state: 'failed',
      revision: 3,
      updatedAt: NOW,
    });
    const atSameRevision = await materializations.find(orgId, 'src-1', HOST_1);
    expect(atSameRevision?.state).toBe('failed');

    await materializations.upsert({
      orgId,
      sourceId: 'src-1',
      hostId: HOST_2,
      origin: 'attached',
      localPath: '/mnt/src-1',
      pathKey: '/mnt/src-1',
      layoutVersion: 2,
      operationId: 'op-3',
      state: 'ready',
      revision: 1,
      updatedAt: NOW,
    });
    expect(
      (await materializations.listForSource(orgId, 'src-1')).map((row) => row.hostId).sort(),
    ).toEqual([HOST_1, HOST_2]);

    await materializations.removeForSource(orgId, 'src-1');
    expect(await materializations.listForSource(orgId, 'src-1')).toEqual([]);
  });

  test('keeps projection revisions monotonic and reports the decision', async () => {
    const orgId = org('projection');
    const base = {
      orgId,
      sourceId: 'src-1',
      hostId: HOST_1,
      state: 'ready' as const,
      lastConfirmedAt: NOW,
      lastErrorCode: null,
      lastConflictPaths: [],
      refreshRequired: false,
    };
    expect(await materializations.upsertProjection({ ...base, revision: 5 })).toBe('applied');
    expect(await materializations.upsertProjection({ ...base, revision: 5 })).toBe('idempotent');
    expect(await materializations.upsertProjection({ ...base, revision: 3 })).toBe('ignored');
    expect(await materializations.upsertProjection({ ...base, revision: 7, state: 'failed' })).toBe(
      'applied',
    );
    const projection = await materializations.findProjection(orgId, 'src-1', HOST_1);
    expect(projection?.revision).toBe(7);
    expect(projection?.state).toBe('failed');
  });

  test('never regresses the projection revision under concurrent upserts', async () => {
    const orgId = org('projection-race');
    const base = {
      orgId,
      sourceId: 'src-1',
      hostId: HOST_1,
      state: 'ready' as const,
      lastConfirmedAt: NOW,
      lastErrorCode: null,
      lastConflictPaths: [],
      refreshRequired: false,
    };
    expect(await materializations.upsertProjection({ ...base, revision: 5 })).toBe('applied');

    const decisions = await Promise.all([
      materializations.upsertProjection({ ...base, revision: 7 }),
      materializations.upsertProjection({ ...base, revision: 3 }),
      materializations.upsertProjection({ ...base, revision: 6 }),
      materializations.upsertProjection({ ...base, revision: 7 }),
    ]);

    expect(decisions[1]).toBe('ignored');
    expect(decisions.filter((decision) => decision === 'applied').length).toBeGreaterThanOrEqual(1);
    const projection = await materializations.findProjection(orgId, 'src-1', HOST_1);
    expect(projection?.revision).toBe(7);
  });

  test('keeps the same source id isolated between two orgs', async () => {
    const orgA = org('isolation-a');
    const orgB = org('isolation-b');
    await seedSource(orgA, 'src-shared');
    await seedSource(orgB, 'src-shared');
    const input = {
      sourceId: 'src-shared',
      hostId: HOST_1,
      origin: 'managed' as const,
      localPath: '/srv/shared',
      pathKey: '/srv/shared',
      layoutVersion: 2 as const,
      operationId: 'op-shared',
      state: 'ready' as const,
      revision: 1,
      updatedAt: NOW,
    };
    await materializations.upsert({ ...input, orgId: orgA });
    await materializations.upsert({
      ...input,
      orgId: orgB,
      localPath: '/srv/other',
      pathKey: '/srv/other',
    });

    expect((await materializations.find(orgA, 'src-shared', HOST_1))?.localPath).toBe(
      '/srv/shared',
    );
    expect((await materializations.find(orgB, 'src-shared', HOST_1))?.localPath).toBe('/srv/other');
  });
}

describe('SourceMaterializationAdapter on SQLite', () => {
  sourceSuite(() => sqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('SourceMaterializationAdapter on Postgres', () => {
  sourceSuite(postgresHarness);
});
