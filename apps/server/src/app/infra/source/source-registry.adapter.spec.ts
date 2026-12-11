import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { SourceAlreadyExistsException } from '../../domain/source/source.error.ts';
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
import { SourceRegistryAdapter } from './source-registry.adapter.ts';

const NOW = '2026-10-22T00:00:00.000Z';
const HOST_1 = '11111111-1111-4111-8111-000000000001';
const HOST_2 = '22222222-2222-4222-8222-000000000002';
const HOME = tempHome('source-registry');

function orgStoreOf(orgIds: string[]): OrgMachineStore {
  return { list: () => orgIds.map((orgId) => ({ orgId })) } as OrgMachineStore;
}

function insertInput(
  orgId: string,
  id: string,
  overrides?: { isDefault?: boolean; name?: string },
) {
  return {
    id,
    orgId,
    name: overrides?.name ?? `source-${id}`,
    description: `description-${id}`,
    distribution: { kind: 'host-bound' as const, hostId: HOST_1 },
    uiVisibility: 'org' as const,
    isDefault: overrides?.isDefault ?? false,
    vcs: {
      engine: 'git' as const,
      remoteUrl: 'https://example.com/repo.git',
      credRef: null,
      defaultBranch: 'main',
    },
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function sourceSuite(createHarness: () => PersistenceHarness): void {
  let harness: PersistenceHarness;
  let adapter: SourceRegistryAdapter;
  const orgIds: string[] = [];

  function org(label: string): string {
    const id = harness.orgId(label);
    orgIds.push(id);
    return id;
  }

  beforeAll(() => {
    harness = createHarness();
    bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
    adapter = new SourceRegistryAdapter(
      harness.provider,
      orgStoreOf(orgIds),
      new RecordingLogger(),
    );
  });

  afterAll(async () => {
    await removeOrgRows(harness.provider, orgIds);
    await harness.close();
    unbindOrgTransactions();
  });

  test('creates, lists, reads, updates and removes a source', async () => {
    const orgId = org('crud');
    const id = 'source-1';
    await adapter.insert(insertInput(orgId, id));

    const listed = await adapter.list(orgId);
    expect(listed.map((row) => row.id)).toEqual([id]);
    expect(listed[0]?.description).toBe(`description-${id}`);
    expect(listed[0]?.vcs?.remoteUrl).toBe('https://example.com/repo.git');

    expect((await adapter.findById(orgId, id))?.name).toBe(`source-${id}`);
    expect(await adapter.findById(orgId, 'missing')).toBeNull();

    await adapter.updateName(orgId, id, 'renamed');
    await adapter.updateVisibility(orgId, id, 'host');
    await adapter.updateDistribution(orgId, id, {
      kind: 'host-bound',
      hostId: HOST_2,
    });
    await adapter.updateVcs(orgId, id, null);
    await adapter.updateAvailability(orgId, id, { hostIds: [HOST_2] });
    await adapter.updateLspJson(orgId, id, '{"servers":[]}');

    const updated = await adapter.findById(orgId, id);
    expect(updated?.name).toBe('renamed');
    expect(updated?.uiVisibility).toBe('host');
    expect(updated?.distribution).toEqual({ kind: 'host-bound', hostId: HOST_2 });
    expect(updated?.vcs).toBeNull();
    expect(updated?.availability).toEqual({ hostIds: [HOST_2] });
    expect(updated?.lspJson).toBe('{"servers":[]}');

    await adapter.remove(orgId, id);
    expect(await adapter.list(orgId)).toEqual([]);
  });

  test('finds the default source and refuses a second default source', async () => {
    const orgId = org('default');
    await adapter.insert(insertInput(orgId, 'workspace', { isDefault: true, name: 'Workspace' }));

    const defaultSource = await adapter.findDefaultSource(orgId);
    expect(defaultSource?.id).toBe('workspace');
    expect(defaultSource?.isDefault).toBe(true);

    await expect(
      adapter.insert(insertInput(orgId, 'workspace-2', { isDefault: true, name: 'Workspace' })),
    ).rejects.toBeInstanceOf(SourceAlreadyExistsException);
    expect((await adapter.list(orgId)).map((row) => row.id)).toEqual(['workspace']);
  });

  test('maps a default source with any name', async () => {
    const orgId = org('default-custom');
    await adapter.insert(insertInput(orgId, 'managed-custom', { isDefault: true, name: 'Custom' }));
    expect((await adapter.findDefaultSource(orgId))?.id).toBe('managed-custom');
  });

  test('moves the default flag between sources', async () => {
    const orgId = org('default-switch');
    await adapter.insert(insertInput(orgId, 'first', { isDefault: true }));
    await adapter.insert(insertInput(orgId, 'second'));

    await adapter.setDefaultSource(orgId, 'second');

    expect((await adapter.findDefaultSource(orgId))?.id).toBe('second');
    expect((await adapter.findById(orgId, 'first'))?.isDefault).toBe(false);
    expect((await adapter.findById(orgId, 'second'))?.isDefault).toBe(true);
  });

  test('resolves a source id across the registered orgs', async () => {
    const orgA = org('resolve-a');
    const orgB = org('resolve-b');
    await adapter.insert(insertInput(orgA, 'source-a'));
    await adapter.insert(insertInput(orgB, 'source-b'));

    expect((await adapter.findBySourceId('source-b'))?.orgId).toBe(orgB);
    expect(await adapter.findBySourceId('missing')).toBeNull();
  });

  test('keeps the same source id isolated between two orgs', async () => {
    const orgA = org('isolation-a');
    const orgB = org('isolation-b');
    await adapter.insert({ ...insertInput(orgA, 'shared'), name: 'in-a' });
    await adapter.insert({ ...insertInput(orgB, 'shared'), name: 'in-b' });

    const rowA = await adapter.findById(orgA, 'shared');
    const rowB = await adapter.findById(orgB, 'shared');
    expect(rowA?.orgId).toBe(orgA);
    expect(rowA?.name).toBe('in-a');
    expect(rowB?.orgId).toBe(orgB);
    expect(rowB?.name).toBe('in-b');

    await adapter.remove(orgA, 'shared');
    expect(await adapter.findById(orgA, 'shared')).toBeNull();
    expect((await adapter.findById(orgB, 'shared'))?.name).toBe('in-b');
  });
}

describe('SourceRegistryAdapter on SQLite', () => {
  sourceSuite(() => sqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('SourceRegistryAdapter on Postgres', () => {
  sourceSuite(postgresHarness);
});
