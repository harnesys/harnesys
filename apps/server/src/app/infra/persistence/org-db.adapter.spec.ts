import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { NodeRepositoryAdapter } from '../org-sqlite/node-repository.adapter.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import { invalidateOrgSqliteCache } from '../org-sqlite/org-sqlite-session.ts';
import { OrgDbAdapter } from './org-db.adapter.ts';
import { RecordingLogger } from './sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from './sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from './transaction/org-transaction.store.ts';

const ORG_ID = 'org-restore';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function orgDbBytes(path: string, orgId: string, name: string): Uint8Array {
  const sqlite = new Database(path, { create: true });
  ensureOrgSchema(
    (sql) => {
      sqlite.exec(sql);
    },
    (sql) => sqlite.query(sql).all() as { name: string }[],
  );
  sqlite
    .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(orgId, name, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  sqlite.close();
  return new Uint8Array(readFileSync(path));
}

describe('OrgDbAdapter SQLite restore', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let orgDb: OrgDbAdapter;

  afterEach(() => {
    unbindOrgTransactions();
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  function setup(): void {
    home = mkdtempSync(join(tmpdir(), 'harnesys-org-restore-'));
    layout = layoutAt(home);
    const provider = new SqlitePersistenceProvider(layout);
    const machineConfig: MachineConfigPort = {
      get: () => ({ id: 'host-1', name: 'spec-host', listen: '127.0.0.1:0', token: 'token' }),
      set: () => undefined,
    };
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    bindOrgTransactions(transactions);
    orgDb = new OrgDbAdapter(
      layout,
      machineConfig,
      provider,
      transactions,
      new NodeRepositoryAdapter(layout, provider),
      new RecordingLogger(),
    );
  }

  test('rejects an artifact from another org and keeps the existing database', async () => {
    setup();
    const artifactPath = join(home, 'foreign.db');
    orgDbBytes(artifactPath, 'another-org', 'Foreign');
    const targetPath = layout.orgDbPath(ORG_ID);
    mkdirSync(layout.orgDir(ORG_ID), { recursive: true });
    orgDbBytes(targetPath, ORG_ID, 'Original');
    const original = readFileSync(targetPath);

    await expect(orgDb.restore(ORG_ID, artifactPath)).rejects.toThrow('belongs to org another-org');

    expect(readFileSync(targetPath)).toEqual(original);
    expect(existsSync(`${targetPath}.restore-tmp`)).toBe(false);
  });

  test('restores an artifact for the same org id', async () => {
    setup();
    const artifactPath = join(home, 'same.db');
    orgDbBytes(artifactPath, ORG_ID, 'Restored');

    await orgDb.restore(ORG_ID, artifactPath);

    const sqlite = new Database(layout.orgDbPath(ORG_ID), { readonly: true });
    try {
      expect(sqlite.query('SELECT name FROM orgs').all()).toEqual([{ name: 'Restored' }]);
    } finally {
      sqlite.close();
    }
  });

  test('accepts an older schema that only carries the orgs table', async () => {
    setup();
    const artifactPath = join(home, 'legacy.db');
    const sqlite = new Database(artifactPath, { create: true });
    sqlite.exec(
      'CREATE TABLE orgs (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, ' +
        'created_at TEXT NOT NULL, updated_at TEXT NOT NULL)',
    );
    sqlite
      .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(ORG_ID, 'Legacy', '2026-01-01', '2026-01-01');
    sqlite.close();

    await orgDb.restore(ORG_ID, artifactPath);

    const restored = new Database(layout.orgDbPath(ORG_ID), { readonly: true });
    try {
      expect(restored.query('SELECT name FROM orgs').all()).toEqual([{ name: 'Legacy' }]);
    } finally {
      restored.close();
    }
  });

  test('rebinds a same-name relay from the artifact before bootstrap', async () => {
    setup();
    const artifactPath = join(home, 'same-host.db');
    const artifact = new Database(artifactPath, { create: true });
    ensureOrgSchema(
      (sql) => {
        artifact.exec(sql);
      },
      (sql) => artifact.query(sql).all() as { name: string }[],
    );
    const now = new Date().toISOString();
    artifact
      .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(ORG_ID, 'Imported', now, now);
    artifact
      .query(
        `INSERT INTO nodes (id, name, role, token_hash, last_seen_at, status, enrolled_at)
         VALUES (?, ?, ?, NULL, NULL, ?, ?), (?, ?, ?, NULL, NULL, ?, ?)`,
      )
      .run(
        'source-relay',
        'spec-host',
        'relay',
        'online',
        now,
        'worker-1',
        'Worker One',
        'worker',
        'online',
        now,
      );
    artifact
      .query(
        `INSERT INTO sources (id, org_id, name, distribution_json, availability_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'src-host',
        ORG_ID,
        'Host Source',
        JSON.stringify({ kind: 'host-bound', hostId: 'source-relay' }),
        JSON.stringify({ hostIds: ['source-relay'] }),
        now,
        now,
      );
    artifact
      .query(
        `INSERT INTO source_materializations (org_id, source_id, host_id, origin, local_path, state, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(ORG_ID, 'src-host', 'source-relay', 'host', '/data/workspace/src-host', 'ready', now);
    artifact
      .query(
        `INSERT INTO execution_profiles (id, org_id, name, system, normalized_name, isolation, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?)`,
      )
      .run('profile-1', ORG_ID, 'Imported', 'imported', 'host', now, now);
    artifact
      .query(
        'INSERT INTO execution_profile_nodes (profile_id, node_id, org_id, created_at) VALUES (?, ?, ?, ?)',
      )
      .run('profile-1', 'source-relay', ORG_ID, now);
    artifact
      .query(
        `INSERT INTO event_claims (run_id, org_id, node_id, lease_until, token)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run('claim-run', ORG_ID, 'source-relay', now, 'token');
    artifact
      .query(
        `INSERT INTO source_write_leases (org_id, source_id, run_id, node_id, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(ORG_ID, 'src-host', 'lease-run', 'source-relay', now);
    artifact.close();

    await orgDb.restore(ORG_ID, artifactPath);
    await orgDb.bootstrapForImport(ORG_ID, 'Imported');

    const restored = new Database(layout.orgDbPath(ORG_ID), { readonly: true });
    try {
      expect(restored.query('SELECT id, name, role FROM nodes ORDER BY id').all()).toEqual([
        { id: 'host-1', name: 'spec-host', role: 'relay' },
        { id: 'worker-1', name: 'Worker One', role: 'worker' },
      ]);
      const source = restored
        .query('SELECT distribution_json, availability_json FROM sources WHERE id = ?')
        .get('src-host') as { distribution_json: string; availability_json: string };
      expect(JSON.parse(source.distribution_json)).toEqual({
        kind: 'host-bound',
        hostId: 'host-1',
      });
      expect(JSON.parse(source.availability_json)).toEqual({ hostIds: ['host-1'] });
      expect(
        restored
          .query('SELECT host_id, local_path FROM source_materializations WHERE source_id = ?')
          .get('src-host'),
      ).toEqual({ host_id: 'host-1', local_path: '/data/workspace/src-host' });
      expect(
        restored
          .query('SELECT node_id FROM execution_profile_nodes WHERE profile_id = ?')
          .get('profile-1'),
      ).toEqual({ node_id: 'host-1' });
      expect(restored.query('SELECT COUNT(*) AS count FROM event_claims').get()).toEqual({
        count: 0,
      });
      expect(restored.query('SELECT COUNT(*) AS count FROM source_write_leases').get()).toEqual({
        count: 0,
      });
    } finally {
      restored.close();
    }
  });

  test('generic bootstrap does not rebind an imported relay', async () => {
    setup();
    const artifactPath = join(home, 'stale.db');
    const artifact = new Database(artifactPath, { create: true });
    ensureOrgSchema(
      (sql) => {
        artifact.exec(sql);
      },
      (sql) => artifact.query(sql).all() as { name: string }[],
    );
    const now = new Date().toISOString();
    artifact
      .query('INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(ORG_ID, 'Imported', now, now);
    artifact
      .query(
        `INSERT INTO nodes (id, name, role, token_hash, last_seen_at, status, enrolled_at)
         VALUES (?, ?, ?, NULL, NULL, ?, ?)`,
      )
      .run('stale-relay', 'spec-host', 'relay', 'online', now);
    artifact
      .query(
        `INSERT INTO sources (id, org_id, name, distribution_json, availability_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'src-host',
        ORG_ID,
        'Host Source',
        JSON.stringify({ kind: 'host-bound', hostId: 'stale-relay' }),
        JSON.stringify({ hostIds: ['stale-relay'] }),
        now,
        now,
      );
    artifact.close();

    await orgDb.restore(ORG_ID, artifactPath);
    await orgDb.bootstrap(ORG_ID, 'Imported');

    const restored = new Database(layout.orgDbPath(ORG_ID), { readonly: true });
    try {
      expect(restored.query('SELECT id, name, role FROM nodes ORDER BY id').all()).toEqual([
        { id: 'host-1', name: 'spec-host (host-1)', role: 'relay' },
        { id: 'stale-relay', name: 'spec-host', role: 'relay' },
      ]);
      const source = restored
        .query('SELECT distribution_json FROM sources WHERE id = ?')
        .get('src-host') as { distribution_json: string };
      expect(JSON.parse(source.distribution_json)).toEqual({
        kind: 'host-bound',
        hostId: 'stale-relay',
      });
    } finally {
      restored.close();
    }
  });
});
