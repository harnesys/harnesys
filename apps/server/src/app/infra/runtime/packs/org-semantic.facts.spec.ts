import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../../config.schema.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { HostFsLayoutAdapter } from '../../fs-layout/host-fs-layout.adapter.ts';
import { invalidateOrgSqliteCache } from '../../org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { findKeyedRow, writeFactRow } from './org-semantic.facts.ts';

const ORG = 'org-semantic-null';

function configAt(home: string): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '', previewSubdomainPrefix: 'preview' },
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

describe('org-semantic.facts NULL thread_id matching', () => {
  let home = '';
  let layout: HostFsLayoutAdapter;
  let provider: SqlitePersistenceProvider | undefined;

  afterEach(async () => {
    unbindOrgTransactions();
    if (home) {
      invalidateOrgSqliteCache(layout, ORG);
    }
    await provider?.onModuleDestroy();
    provider = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  test('findKeyedRow matches thread_id IS NULL when threadId is undefined', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-semantic-null-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    const session = await provider.openOrg(ORG);
    const scopeId = { orgId: ORG, agentName: 'agent-1' };

    const first = await writeFactRow(
      session.kysely,
      scopeId,
      { scope: 'session', key: 'pref', text: 'v1', source: 'human' },
      { kind: 'none' },
    );

    const found = await findKeyedRow(session.kysely, scopeId, 'session', 'pref', undefined);
    expect(found?.id).toBe(first.id);
    expect(found?.thread_id).toBeNull();

    // Upserting the same key without threadId must update in place instead of inserting a duplicate.
    const updated = await writeFactRow(
      session.kysely,
      scopeId,
      { scope: 'session', key: 'pref', text: 'v2', source: 'human' },
      { kind: 'none' },
    );
    expect(updated.id).toBe(first.id);
    const allRows = await session.kysely
      .selectFrom('memory_facts')
      .selectAll()
      .where('org_id', '=', ORG)
      .execute();
    expect(allRows).toHaveLength(1);
    expect(allRows[0]?.text).toBe('v2');
  });
});
