import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MachineOrgEntry } from '@harnesys/contracts';
import type { AppConfig } from '../../../config.schema.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { HostFsLayoutAdapter } from '../../infra/fs-layout/host-fs-layout.adapter.ts';
import { NodeRepositoryAdapter } from '../../infra/org-sqlite/node-repository.adapter.ts';
import { openOrgSqlite } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { OrgDbAdapter } from '../../infra/persistence/org-db.adapter.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { DeleteOrgUseCase } from './delete-org.use-case.ts';

const ORG_ID = 'org-delete';

function testConfig(home: string): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '' },
    githubApp: {
      appId: '',
      privateKey: '',
      clientId: '',
      clientSecret: '',
      webhookSecret: '',
      appSlug: '',
    },
  };
}

class MemoryStore extends OrgMachineStore {
  private readonly entries = new Map<string, MachineOrgEntry>();

  constructor(entry: MachineOrgEntry) {
    super();
    this.entries.set(entry.orgId, entry);
  }

  list(): MachineOrgEntry[] {
    return [...this.entries.values()];
  }

  upsert(entry: MachineOrgEntry): void {
    this.entries.set(entry.orgId, entry);
  }

  remove(orgId: string): void {
    this.entries.delete(orgId);
  }

  getActive(): string | null {
    return null;
  }

  setActive(): void {}

  get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.get(orgId);
  }
}

class FailingTeardown extends OrgDbPort {
  async bootstrap(): Promise<void> {}
  async bootstrapForImport(): Promise<void> {}
  async rename(): Promise<void> {}
  async remove(): Promise<void> {}
  async exists(): Promise<boolean> {
    return false;
  }
  async snapshot(): Promise<void> {}
  async restore(): Promise<void> {}
  teardown<T>(): Promise<T> {
    return Promise.reject(new Error('teardown failed'));
  }
}

describe('DeleteOrgUseCase', () => {
  let home = '';

  afterEach(() => {
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('closes the org database before removing the org directory', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'worker' });
    const provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    const orgDb = new OrgDbAdapter(
      layout,
      null as never,
      provider,
      transactions,
      new NodeRepositoryAdapter(layout, provider),
      new RecordingLogger(),
    );
    const useCase = new DeleteOrgUseCase(
      store,
      layout,
      null as never,
      orgDb,
      new RecordingLogger(),
    );
    const opened = openOrgSqlite(layout, ORG_ID);

    await useCase.execute({ orgId: ORG_ID });

    expect(() => opened.sqlite.query('SELECT 1 AS value').get()).toThrow();
    expect(existsSync(layout.orgDir(ORG_ID))).toBe(false);
    expect(store.get(ORG_ID)).toBeUndefined();
  });

  test('keeps the org when teardown fails', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-delete-org-'));
    const layout = new HostFsLayoutAdapter(testConfig(home));
    layout.ensureOrgDir(ORG_ID);
    const store = new MemoryStore({ orgId: ORG_ID, name: 'Org', description: '', role: 'worker' });
    const useCase = new DeleteOrgUseCase(
      store,
      layout,
      null as never,
      new FailingTeardown(),
      new RecordingLogger(),
    );

    await expect(useCase.execute({ orgId: ORG_ID })).rejects.toThrow('teardown failed');

    expect(existsSync(layout.orgDir(ORG_ID))).toBe(true);
    expect(store.get(ORG_ID)).toBeDefined();
  });
});
