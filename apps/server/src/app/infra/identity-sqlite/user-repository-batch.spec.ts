import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { runAttributionNamesOf } from '../../application/threads/run-attribution.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { UserRepositoryAdapter } from '../identity-sqlite/user-repository.adapter.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';

const NOW = '2026-06-01T00:00:00.000Z';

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

describe('UserRepositoryAdapter.findByIds batch lookup', () => {
  let home = '';
  let provider: SqlitePersistenceProvider | undefined;

  afterEach(async () => {
    await provider?.onModuleDestroy();
    provider = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  test('batches user lookups across chunks and avoids N+1 in runAttributionNamesOf', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-user-batch-'));
    const layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    const users = new UserRepositoryAdapter(provider);

    await users.insert({
      id: 'u-1',
      login: 'alice',
      name: 'Alice',
      passwordHash: 'h',
      createdAt: NOW,
    });
    await users.insert({
      id: 'u-2',
      login: 'bob',
      name: 'Bob',
      passwordHash: 'h',
      createdAt: NOW,
    });

    const ids = ['u-1', 'u-2', 'u-1', ...Array.from({ length: 600 }, (_, i) => `missing-${i}`)];
    const batch = await users.findByIds(ids);
    expect(batch.map((u) => u.id).sort()).toEqual(['u-1', 'u-2']);

    let findByIdCalls = 0;
    let findByIdsCalls = 0;
    const origFindById = users.findById.bind(users);
    const origFindByIds = users.findByIds.bind(users);
    users.findById = async (id) => {
      findByIdCalls += 1;
      return origFindById(id);
    };
    users.findByIds = async (userIds) => {
      findByIdsCalls += 1;
      return origFindByIds(userIds);
    };

    const names = await runAttributionNamesOf(users, { list: async () => [] } as never, 'org-1', [
      {
        runId: 'r-1',
        threadId: 't-1',
        status: 'running',
        startedByUserId: 'u-1',
        via: 'direct',
        onNodeId: null,
      },
      {
        runId: 'r-2',
        threadId: 't-2',
        status: 'running',
        startedByUserId: 'u-2',
        via: 'direct',
        onNodeId: null,
      },
    ]);

    expect(findByIdCalls).toBe(0);
    expect(findByIdsCalls).toBe(1);
    expect(names.userNameOf('u-1')).toBe('Alice');
    expect(names.userNameOf('u-2')).toBe('Bob');
  });
});
