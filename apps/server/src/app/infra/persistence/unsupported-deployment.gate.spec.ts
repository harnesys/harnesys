import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DefaultErrorFilter } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { AppConfigSchema } from '../../../config.schema.ts';
import { EnsureWorkspaceUseCase } from '../../application/source/ensure-workspace.use-case.ts';
import { ListSourcesUseCase } from '../../application/source/list-sources.use-case.ts';
import { SourcePathView } from '../../application/source/source-path-view.ts';
import { SourceViewMapper } from '../../application/source/source-view.mapper.ts';
import { describeDeploymentCapabilities } from '../../domain/persistence/deployment-capabilities.ts';
import { UnsupportedOnThisDeploymentException } from '../../domain/persistence/storage-mode.error.ts';
import { bindStorageMode, unbindStorageMode } from '../../domain/persistence/storage-mode.ts';
import {
  type AcquireSourcePathLockInput,
  SourcePathLockPort,
  type SourcePathLockRecord,
} from '../../domain/source/path-lock.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import {
  closeIdentitySqlite,
  identitySqliteHandle,
} from '../identity-sqlite/identity-sqlite-session.ts';
import { MachineConfigAdapter } from '../machine-json/machine-config.adapter.ts';
import { OrgMachineStoreAdapter } from '../machine-json/org-machine-store.adapter.ts';
import {
  closeMachineSqlite,
  machineSqliteHandle,
} from '../machine-sqlite/machine-sqlite-session.ts';
import { openOrgSqlite, orgSqliteHandle, withOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { SourceMaterializationAdapter } from '../source/source-materialization.adapter.ts';
import { SourceRegistryAdapter } from '../source/source-registry.adapter.ts';

const ORG_ID = 'org-postgres-gate';
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function configAt(home: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    harnesys: { home },
  });
}

function capture(work: () => unknown): unknown {
  try {
    work();
    return undefined;
  } catch (error) {
    return error;
  }
}

describe('deployment capabilities in postgres mode', () => {
  test('org data is available and stored in Postgres', () => {
    const capabilities = describeDeploymentCapabilities('postgres');

    const orgData = capabilities.groups.find((group) => group.id === 'org-data');
    expect(orgData).toEqual(expect.objectContaining({ id: 'org-data', status: 'available' }));
    expect(orgData?.detail).toContain('Postgres');
    expect(orgData?.detail).toContain('data.db');
    expect(capabilities.groups.every((group) => group.status === 'available')).toBe(true);
  });
});

describe('SQLite file access on a postgres deployment', () => {
  let home: string;
  let layout: HostFsLayoutAdapter;
  let logger: RecordingLogger;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-postgres-gate-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    logger = new RecordingLogger();
    bindStorageMode('postgres');
  });

  afterEach(async () => {
    await closeIdentitySqlite(layout);
    await closeMachineSqlite(layout);
    unbindStorageMode();
    rmSync(home, { recursive: true, force: true });
  });

  test('org, identity and machine accessors are refused and create no database files', async () => {
    const errors = [
      capture(() => orgSqliteHandle(layout, ORG_ID)),
      capture(() => openOrgSqlite(layout, ORG_ID)),
      capture(() => withOrgSqlite(layout, ORG_ID, () => 'unreachable')),
      capture(() => identitySqliteHandle(layout)),
      capture(() => machineSqliteHandle(layout)),
    ];

    for (const error of errors) {
      expect(error).toBeInstanceOf(UnsupportedOnThisDeploymentException);
      if (!(error instanceof UnsupportedOnThisDeploymentException)) {
        throw new Error('expected UnsupportedOnThisDeploymentException');
      }
      expect(error.errorCode).toBe('UNSUPPORTED_ON_THIS_DEPLOYMENT');
      expect(error.status).toBe(503);
      expect(error.message).toContain('SQLite-backed');
      expect(error.message.length).toBeGreaterThan(0);
    }

    const response = new DefaultErrorFilter(logger).map(errors[0], {
      path: '/api/fleet/promote/promote-token/org.db',
    });
    expect(response.statusCode).toBe(503);
    expect(response.errorCode).toBe('UNSUPPORTED_ON_THIS_DEPLOYMENT');
    expect(response.path).toBe('/api/fleet/promote/promote-token/org.db');
    expectDBFilesAbsent(layout, ORG_ID);
    expect(existsSync(join(home, 'orgs', ORG_ID))).toBe(false);
  });

  test('the SQLite persistence provider refuses every session in postgres mode', async () => {
    const provider = new SqlitePersistenceProvider(layout);

    await expect(provider.openOrg(ORG_ID)).rejects.toBeInstanceOf(
      UnsupportedOnThisDeploymentException,
    );
    await expect(provider.openIdentity()).rejects.toBeInstanceOf(
      UnsupportedOnThisDeploymentException,
    );
    await expect(provider.openMachine()).rejects.toBeInstanceOf(
      UnsupportedOnThisDeploymentException,
    );
    expectDBFilesAbsent(layout, ORG_ID);
  });
});

describePostgres('org data route on a postgres deployment', () => {
  let home: string;
  let layout: HostFsLayoutAdapter;
  let logger: RecordingLogger;
  let provider: PostgresPersistenceProvider;
  let orgId: string;

  beforeAll(async () => {
    bindStorageMode('postgres');
    home = mkdtempSync(join(tmpdir(), 'harnesys-postgres-route-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    logger = new RecordingLogger();
    provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
    orgId = uniqueId('postgres-gate');
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('orgs')
      .values({
        id: orgId,
        name: orgId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .execute();
  });

  afterAll(async () => {
    const session = await provider.openOrg(orgId);
    await session.kysely.deleteFrom('sources').where('org_id', '=', orgId).execute();
    await session.kysely.deleteFrom('orgs').where('id', '=', orgId).execute();
    await provider.onModuleDestroy();
    unbindStorageMode();
    rmSync(home, { recursive: true, force: true });
  });

  test('the sources use case returns the managed workspace instead of the 503 gate', async () => {
    const config = configAt(home);
    const machineConfig = new MachineConfigAdapter(layout, config);
    const sources = new SourceRegistryAdapter(provider, new OrgMachineStoreAdapter(layout), logger);
    const materializations = new SourceMaterializationAdapter(provider);
    const ensureWorkspace = new EnsureWorkspaceUseCase(
      layout,
      sources,
      materializations,
      machineConfig,
      new OrgTransactionStore(provider, logger),
      new FakePathLocks(),
      new FakePathOwners(),
    );
    const listSources = new ListSourcesUseCase(
      sources,
      ensureWorkspace,
      new SourceViewMapper(machineConfig),
      new SourcePathView(sources, materializations, {} as never),
    );

    const response = await listSources.execute({ orgId, surfaceHostId: null });

    expect(response.sources).toHaveLength(1);
    expect(response.sources[0]).toMatchObject({
      name: 'Workspace',
      managed: true,
      uiVisibility: 'org',
    });
    expectDBFilesAbsent(layout, orgId);
  });
});

class FakePathLocks extends SourcePathLockPort {
  async acquire(input: AcquireSourcePathLockInput): Promise<SourcePathLockRecord> {
    return {
      orgId: input.orgId,
      hostId: input.hostId,
      operationId: input.operationId,
      kind: input.kind,
      sourceId: input.sourceId ?? null,
      worktreeId: input.worktreeId ?? null,
      phase: 'prepared',
      journal: [],
      acquiredAt: input.now,
      expiresAt: input.now,
    };
  }
  async find(): Promise<SourcePathLockRecord | null> {
    return null;
  }
  async setPhase(): Promise<void> {}
  async appendJournal(): Promise<void> {}
  async renew(): Promise<SourcePathLockRecord> {
    throw new Error('source path lock renew is not used by this spec');
  }
  async release(): Promise<void> {}
  async findExpired(): Promise<SourcePathLockRecord[]> {
    return [];
  }
}

class FakePathOwners extends SourcePathOwnerPort {
  async claim(): Promise<void> {}
  async release(): Promise<void> {}
  async releaseByOrg(): Promise<void> {}
  async findOwner(): Promise<null> {
    return null;
  }
}

function expectDBFilesAbsent(layout: HostFsLayoutAdapter, orgId: string): void {
  const orgDb = layout.orgDbPath(orgId);
  expect(existsSync(orgDb)).toBe(false);
  expect(existsSync(`${orgDb}-wal`)).toBe(false);
  expect(existsSync(`${orgDb}-shm`)).toBe(false);
  expect(existsSync(layout.identityDbPath())).toBe(false);
  expect(existsSync(layout.machineDbPath())).toBe(false);
}
