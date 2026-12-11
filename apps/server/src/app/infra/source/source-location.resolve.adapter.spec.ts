import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourceMaterializationAbsentException } from '../../domain/source/source.error.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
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
import { SourceLocationAdapter } from './source-location.adapter.ts';
import { SourceMaterializationAdapter } from './source-materialization.adapter.ts';
import { SourceRegistryAdapter } from './source-registry.adapter.ts';

const NOW = '2026-10-22T00:00:00.000Z';
const HOST_1 = '11111111-1111-4111-8111-000000000001';
const HOST_2 = '22222222-2222-4222-8222-000000000002';
const HOME = tempHome('source-location');
const BASE = mkdtempSync(join(tmpdir(), 'harnesys-source-location-data-'));

function connectionPort(): HostConnectionRepositoryPort {
  const port: Pick<HostConnectionRepositoryPort, 'findById'> = { findById: async () => null };
  return port as HostConnectionRepositoryPort;
}

function worktreeOf(rows: Map<string, RepositoryWorktree>): RepositoryWorktreePort {
  const port: Pick<RepositoryWorktreePort, 'findById'> = {
    findById: async (_orgId: string, worktreeId: string) => rows.get(worktreeId) ?? null,
  };
  return port as RepositoryWorktreePort;
}

function locationSuite(createHarness: () => PersistenceHarness): void {
  let harness: PersistenceHarness;
  let sources: SourceRegistryAdapter;
  let materializations: SourceMaterializationAdapter;
  let adapter: SourceLocationAdapter;
  const orgIds: string[] = [];
  const worktrees = new Map<string, RepositoryWorktree>();

  function org(label: string): string {
    const id = harness.orgId(label);
    orgIds.push(id);
    return id;
  }

  function localPath(orgId: string, sourceId: string): string {
    const dir = join(BASE, 'local', orgId, sourceId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  beforeAll(() => {
    harness = createHarness();
    bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
    const orgStore = { list: () => orgIds.map((orgId) => ({ orgId })) } as OrgMachineStore;
    sources = new SourceRegistryAdapter(harness.provider, orgStore, new RecordingLogger());
    materializations = new SourceMaterializationAdapter(harness.provider);
    adapter = new SourceLocationAdapter(
      sources,
      materializations,
      worktreeOf(worktrees),
      connectionPort(),
    );
  });

  afterAll(async () => {
    await removeOrgRows(harness.provider, orgIds);
    await harness.close();
    unbindOrgTransactions();
  });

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

  async function seed(
    orgId: string,
    sourceId: string,
    input: { state: 'ready' | 'failed'; localPath: string },
  ): Promise<void> {
    await seedSource(orgId, sourceId);
    await materializations.upsert({
      orgId,
      sourceId,
      hostId: HOST_1,
      origin: 'managed',
      localPath: input.localPath,
      pathKey: sourcePathKey(input.localPath),
      layoutVersion: 2,
      operationId: `op-${orgId}-${sourceId}`,
      state: input.state,
      lastError: input.state === 'failed' ? 'clone failed' : null,
      revision: 1,
      updatedAt: NOW,
    });
  }

  test('resolves an attached ready source on its host', async () => {
    const orgId = org('resolve');
    const path = localPath(orgId, 'src-1');
    await seed(orgId, 'src-1', { state: 'ready', localPath: path });
    const resolved = await adapter.resolve({ orgId, sourceId: 'src-1', hostId: HOST_1 });
    expect(resolved.absoluteRoot).toBe(path);
    expect(resolved.pathKind).toBe('source');
    expect(resolved.worktreeId).toBeNull();
  });

  test('resolves a worktree from the stored worktree path', async () => {
    const orgId = org('worktree');
    await seed(orgId, 'src-1', { state: 'ready', localPath: localPath(orgId, 'src-1') });
    const worktreeDir = join(BASE, 'worktrees', orgId, 'src-1', 'wt-1');
    mkdirSync(worktreeDir, { recursive: true });
    worktrees.set('wt-1', {
      id: 'wt-1',
      orgId,
      sourceId: 'src-1',
      hostId: HOST_1,
      branch: 'feature',
      baseCommit: null,
      path: worktreeDir,
      pathKey: sourcePathKey(worktreeDir),
      isPrimary: false,
      layoutVersion: 2,
      state: 'ready',
      activeRunId: null,
      operationId: 'op-wt-1',
      issueId: null,
      lastErrorCode: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const resolved = await adapter.resolve({
      orgId,
      sourceId: 'src-1',
      hostId: HOST_1,
      worktreeId: 'wt-1',
    });
    expect(resolved.absoluteRoot).toBe(worktreeDir);
    expect(resolved.pathKind).toBe('worktree');
    expect(resolved.worktreeId).toBe('wt-1');
  });

  test('throws when the materialization is missing', async () => {
    const orgId = org('missing');
    await seedSource(orgId, 'src-1');
    await expect(
      adapter.resolve({ orgId, sourceId: 'src-1', hostId: HOST_1 }),
    ).rejects.toBeInstanceOf(SourceMaterializationAbsentException);
  });

  test('throws when the materialization failed', async () => {
    const orgId = org('failed');
    await seed(orgId, 'src-1', { state: 'failed', localPath: localPath(orgId, 'src-1') });
    await expect(adapter.resolve({ orgId, sourceId: 'src-1', hostId: HOST_1 })).rejects.toThrow(
      /clone failed/,
    );
  });

  test('rejects a source bound to another host', async () => {
    const orgId = org('host-mismatch');
    await seed(orgId, 'src-1', { state: 'ready', localPath: localPath(orgId, 'src-1') });
    await expect(adapter.resolve({ orgId, sourceId: 'src-1', hostId: HOST_2 })).rejects.toThrow(
      /bound to host/,
    );
  });

  test('keeps the same source id isolated between two orgs', async () => {
    const orgA = org('isolation-a');
    const orgB = org('isolation-b');
    const pathA = localPath(orgA, 'src-shared');
    const pathB = localPath(orgB, 'src-shared');
    await seed(orgA, 'src-shared', { state: 'ready', localPath: pathA });
    await seed(orgB, 'src-shared', { state: 'ready', localPath: pathB });

    expect(
      (await adapter.resolve({ orgId: orgA, sourceId: 'src-shared', hostId: HOST_1 })).absoluteRoot,
    ).toBe(pathA);
    expect(
      (await adapter.resolve({ orgId: orgB, sourceId: 'src-shared', hostId: HOST_1 })).absoluteRoot,
    ).toBe(pathB);
  });
}

describe('SourceLocationAdapter on SQLite', () => {
  locationSuite(() => sqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('SourceLocationAdapter on Postgres', () => {
  locationSuite(postgresHarness);
});

afterAll(() => {
  rmSync(BASE, { recursive: true, force: true });
});
