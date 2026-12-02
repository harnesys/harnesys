import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DefaultErrorFilter } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { AppConfigSchema } from '../../../config.schema.ts';
import { EnsureWorkspaceUseCase } from '../../application/source/ensure-workspace.use-case.ts';
import { ListSourcesUseCase } from '../../application/source/list-sources.use-case.ts';
import { SourceViewMapper } from '../../application/source/source-view.mapper.ts';
import { UnsupportedOnThisDeploymentException } from '../../domain/persistence/storage-mode.error.ts';
import { bindStorageMode, unbindStorageMode } from '../../domain/persistence/storage-mode.ts';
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
import {
  openOrgSqlite,
  orgSqliteHandle,
  withOrgSqlite,
  withOrgSqliteAsync,
} from '../org-sqlite/org-sqlite-session.ts';
import { DeploymentStorageAdapter } from '../persistence/deployment-storage.adapter.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { SourceRegistryAdapter } from '../source/source-registry.adapter.ts';

const ORG_ID = 'org-postgres-gate';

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

describe('SQLite access on a postgres deployment', () => {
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

  test('org, identity and machine accessors fail with the gate and create no database files', async () => {
    const errors = [
      capture(() => orgSqliteHandle(layout, ORG_ID)),
      capture(() => openOrgSqlite(layout, ORG_ID)),
      capture(() => withOrgSqlite(layout, ORG_ID, () => 'unreachable')),
      await captureAsync(() => withOrgSqliteAsync(layout, ORG_ID, () => 'unreachable')),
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
      expect(error.message.length).toBeGreaterThan(0);
    }
    expectDBFilesAbsent(layout, home);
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
    expectDBFilesAbsent(layout, home);
  });

  test('the sources endpoint surfaces the gate as a 503 ErrorResponse', async () => {
    const config = configAt(home);
    const machineConfig = new MachineConfigAdapter(layout, config);
    const provider = new SqlitePersistenceProvider(layout);
    const sources = new SourceRegistryAdapter(provider, new OrgMachineStoreAdapter(layout), logger);
    const ensureWorkspace = new EnsureWorkspaceUseCase(
      layout,
      sources,
      {} as never,
      machineConfig,
      new DeploymentStorageAdapter(),
      new OrgTransactionStore(provider, logger),
      logger,
    );
    const listSources = new ListSourcesUseCase(
      sources,
      ensureWorkspace,
      new SourceViewMapper(machineConfig),
    );

    const error = await captureAsync(() =>
      listSources.execute({ orgId: ORG_ID, surfaceHostId: null }),
    );
    expect(error).toBeInstanceOf(UnsupportedOnThisDeploymentException);

    const response = new DefaultErrorFilter(logger).map(error, {
      path: `/api/orgs/${ORG_ID}/sources`,
    });
    expect(response.statusCode).toBe(503);
    expect(response.errorCode).toBe('UNSUPPORTED_ON_THIS_DEPLOYMENT');
    expect(response.message.length).toBeGreaterThan(0);
    expect(response.path).toBe(`/api/orgs/${ORG_ID}/sources`);
    expectDBFilesAbsent(layout, home);
  });
});

async function captureAsync(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
    return undefined;
  } catch (error) {
    return error;
  }
}

function expectDBFilesAbsent(layout: HostFsLayoutAdapter, home: string): void {
  const orgDb = layout.orgDbPath(ORG_ID);
  expect(existsSync(orgDb)).toBe(false);
  expect(existsSync(`${orgDb}-wal`)).toBe(false);
  expect(existsSync(`${orgDb}-shm`)).toBe(false);
  expect(existsSync(layout.identityDbPath())).toBe(false);
  expect(existsSync(layout.machineDbPath())).toBe(false);
  expect(existsSync(join(home, 'orgs', ORG_ID))).toBe(false);
}
