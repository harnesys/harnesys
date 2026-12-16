import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { AppConfigSchema } from '../../../config.schema.ts';
import type { FilesWatcherPort } from '../../domain/knowledge/files-watcher.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import {
  invalidateOrgSqliteCache,
  type OrgSqliteHandle,
  openOrgSqlite,
  teardownOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { KnowledgeAdapter } from './knowledge.adapter.ts';
import { KnowledgeIndexEventsAdapter } from './knowledge-index-events.adapter.ts';

const ORG_ID = 'org-knowledge';

function configAt(home: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    harnesys: { home },
  });
}

const filesWatcher: FilesWatcherPort = {
  watch: () => () => {},
  listTree: async () => [],
};

describe('KnowledgeAdapter teardown', () => {
  let home = '';
  let layout: HostFsLayoutAdapter;
  let handle: OrgSqliteHandle | undefined;

  afterEach(() => {
    unbindOrgTransactions();
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
    }
    handle = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('evicts the per-org runtime so the next use reopens the new database', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-knowledge-teardown-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    const provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    const adapter = new KnowledgeAdapter(
      layout,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      new KnowledgeIndexEventsAdapter(),
      filesWatcher,
      provider,
      null as never,
      new RecordingLogger(),
    );
    await adapter.cancel(ORG_ID, 'source-1');
    handle = openOrgSqlite(layout, ORG_ID);

    await teardownOrgSqlite(layout, ORG_ID);

    expect(() => handle?.sqlite.query('SELECT 1 AS value').get()).toThrow();
    await expect(adapter.getIndexState(ORG_ID, 'source-1')).resolves.toMatchObject({
      sourceId: 'source-1',
      status: 'idle',
    });
    await expect(adapter.getSettings(ORG_ID, 'source-1')).resolves.toMatchObject({
      sourceId: 'source-1',
    });
    await expect(adapter.cancel(ORG_ID, 'source-1')).resolves.toBeDefined();
  });
});
