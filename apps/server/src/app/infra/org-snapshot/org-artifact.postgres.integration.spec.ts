import { Database } from 'bun:sqlite';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { OrgDbAdapter } from '../persistence/org-db.adapter.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { countTargetRows, seedOrg, tableCounts } from './org-artifact.postgres.fixture.ts';
import { expectWaveOneExport, expectWaveOneImport } from './org-artifact.wave1.assertions.ts';
import { clearPostgresOrg, readOrgArtifact } from './org-artifact-reader.ts';
import { beginRepeatableReadExport, writeOrgArtifact } from './org-artifact-writer.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const createdOrgIds: string[] = [];

describePostgres('logical org artifact on Postgres', () => {
  let provider: PostgresPersistenceProvider;
  let session: OrgSession;
  let workDir = '';

  beforeAll(async () => {
    provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
    session = await provider.openOrg(uniqueId('artifact-main'));
    workDir = mkdtempSync(join(tmpdir(), 'harnesys-artifact-'));
  });

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await clearPostgresOrg(session.kysely, orgId);
    }
    await provider?.onModuleDestroy();
    if (workDir) {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  test('export writes an org-scoped SQLite artifact with dialect values', async () => {
    const source = addOrg('source');
    const other = addOrg('other');
    await seedOrg(session.kysely, source, 'Source');
    await seedOrg(session.kysely, other, 'Other');
    const artifactPath = join(workDir, 'source.db');
    const report = await writeOrgArtifact(session.kysely, source, artifactPath);

    const artifact = new Database(artifactPath, { readonly: true });
    try {
      expect(artifact.query('SELECT id, name FROM orgs').all()).toEqual([
        { id: source, name: 'Source' },
      ]);
      const counts = tableCounts(artifact);
      expect(counts.get('agents')).toBe(2);
      expect(counts.get('threads')).toBe(2);
      expect(counts.get('runs')).toBe(2);
      expect(counts.get('issues')).toBe(2);
      expectWaveOneExport(artifact, counts, source);
      expect(
        artifact.query('SELECT COUNT(*) AS count FROM agents WHERE org_id = ?').get(other),
      ).toEqual({ count: 0 });
      expect(
        artifact.query('SELECT COUNT(*) AS count FROM threads WHERE org_id = ?').get(other),
      ).toEqual({ count: 0 });
      expect(
        artifact.query('SELECT docker_available FROM nodes WHERE id = ?').get('node-1'),
      ).toEqual({ docker_available: 1 });
      expect(
        artifact.query('SELECT enabled FROM llm_providers WHERE id = ?').get('provider-1'),
      ).toEqual({ enabled: 0 });
      const chunk = artifact
        .query('SELECT embedding FROM knowledge_chunks WHERE id = ?')
        .get(`${source}-chunk-1`) as { embedding: Uint8Array };
      expect(chunk.embedding).toEqual(new Uint8Array([1, 2, 3]));
      expect(artifact.query('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(
        artifact.query('SELECT parent_thread_id FROM threads WHERE id = ?').get('thread-2'),
      ).toEqual({ parent_thread_id: 'thread-1' });
    } finally {
      artifact.close();
    }
    expect(report.tables.find((table) => table.table === 'agents')?.rows).toBe(2);
  });

  test('import restores the artifact into a different Postgres org in FK order', async () => {
    const source = addOrg('import-source');
    const target = addOrg('import-target');
    const artifactPath = join(workDir, 'import.db');
    await seedOrg(session.kysely, source, 'Import Source');
    const exportReport = await writeOrgArtifact(session.kysely, source, artifactPath);
    await clearPostgresOrg(session.kysely, source);

    const report = await session.kysely
      .transaction()
      .execute((transaction) => readOrgArtifact(transaction, target, artifactPath));

    expect(report.sourceOrgId).toBe(source);
    expect(report.sourceOrgName).toBe('Import Source');
    expect(report.orgId).toBe(target);
    expect(report.artifact.integrity).toBe('ok');
    expect(report.artifact.foreignKeys).toBe('ok');
    expect(report.artifact.sizeBytes).toBeGreaterThan(0);
    expect(report.artifact.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(report.artifact.schemaVersion).toBeNull();
    expect(report.skippedArtifactTables).toEqual(
      expect.arrayContaining(['addons', 'integrations']),
    );
    const order = report.tables.map((table) => table.table);
    expect(order.indexOf('agents')).toBeLessThan(order.indexOf('runs'));
    expect(order.indexOf('issues')).toBeLessThan(order.indexOf('threads'));

    const artifact = new Database(artifactPath, { readonly: true });
    try {
      for (const table of exportReport.tables) {
        const artifactCount = (
          artifact.query(`SELECT COUNT(*) AS count FROM "${table.table}"`).get() as {
            count: number;
          }
        ).count;
        const scope = table.table === 'orgs' ? 'id' : 'org_id';
        const targetCount = await countTargetRows(session.kysely, table.table, scope, target);
        expect(targetCount).toBe(artifactCount);
      }
    } finally {
      artifact.close();
    }

    const runs = await session.kysely
      .selectFrom('runs')
      .innerJoin('agents', (join) =>
        join.onRef('agents.org_id', '=', 'runs.org_id').onRef('agents.id', '=', 'runs.agent_id'),
      )
      .select(['runs.run_id', 'agents.id'])
      .where('runs.org_id', '=', target)
      .execute();
    expect(runs).toHaveLength(2);
    await expectWaveOneImport(session.kysely, target);
    expect(
      await session.kysely
        .selectFrom('threads')
        .select(['id', 'parent_thread_id'])
        .where('org_id', '=', target)
        .orderBy('id')
        .execute(),
    ).toEqual([
      { id: 'thread-1', parent_thread_id: null },
      { id: 'thread-2', parent_thread_id: 'thread-1' },
    ]);
    expect(
      await session.kysely
        .selectFrom('issues')
        .select(['id', 'parent_issue_id'])
        .where('org_id', '=', target)
        .orderBy('id')
        .execute(),
    ).toEqual([
      { id: 'issue-1', parent_issue_id: null },
      { id: 'issue-2', parent_issue_id: 'issue-1' },
    ]);
    expect(
      await session.kysely
        .selectFrom('nodes')
        .select('docker_available')
        .where('org_id', '=', target)
        .executeTakeFirst(),
    ).toEqual({ docker_available: true });
    expect(
      await session.kysely
        .selectFrom('knowledge_chunks')
        .select('embedding')
        .where('org_id', '=', target)
        .executeTakeFirst(),
    ).toEqual({ embedding: Buffer.from([1, 2, 3]) });
    expect(await countTargetRows(session.kysely, 'orgs', 'id', target)).toBe(1);
  });

  test('the org-db adapter never falls back to org.db on Postgres', async () => {
    const source = addOrg('adapter-source');
    const target = addOrg('adapter-target');
    await seedOrg(session.kysely, source, 'Adapter Source');
    const layout = new FakeLayout();
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    const orgDb = new OrgDbAdapter(
      layout,
      null as never,
      provider,
      transactions,
      null as never,
      new RecordingLogger(),
    );
    const artifactPath = join(layout.root, 'adapter.db');
    try {
      await orgDb.snapshot(source, artifactPath);
      expect(existsSync(artifactPath)).toBe(true);
      expect(existsSync(layout.orgDbPath(source))).toBe(false);
      await clearPostgresOrg(session.kysely, source);
      await orgDb.restore(target, artifactPath);
      expect(existsSync(layout.orgDbPath(target))).toBe(false);
      expect(await orgDb.exists(target)).toBe(true);
      expect(await orgDb.exists(addOrg('adapter-absent'))).toBe(false);
      expect(
        await session.kysely
          .selectFrom('agents')
          .select('org_id')
          .where('org_id', '=', target)
          .execute(),
      ).toHaveLength(2);
    } finally {
      await clearPostgresOrg(session.kysely, target);
      rmSync(layout.root, { recursive: true, force: true });
    }
  });

  test('a repeatable-read export ignores rows committed between selects', async () => {
    const source = addOrg('snapshot-source');
    await seedOrg(session.kysely, source, 'Snapshot Source');
    const observed = await session.kysely.transaction().execute(async (transaction) => {
      await beginRepeatableReadExport(transaction);
      const before = await transaction
        .selectFrom('agents')
        .select('id')
        .where('org_id', '=', source)
        .execute();
      await session.kysely
        .insertInto('agents')
        .values({
          org_id: source,
          id: 'agent-3',
          name: 'Agent Three',
          role: 'worker',
          instructions: 'third',
          model: 'model-c',
          level: 'top',
          placement: '{"prefer":"any"}',
          status: 'active',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .execute();
      const after = await transaction
        .selectFrom('agents')
        .select('id')
        .where('org_id', '=', source)
        .execute();
      return { before: before.length, after: after.length };
    });

    expect(observed).toEqual({ before: 2, after: 2 });
    expect(await countTargetRows(session.kysely, 'agents', 'org_id', source)).toBe(3);
  });

  test('cleanup removes Postgres-only org tables such as model_quota_reservations', async () => {
    const source = addOrg('cleanup-source');
    await seedOrg(session.kysely, source, 'Cleanup Source');
    await sql`
      INSERT INTO model_quota_reservations
        (org_id, reservation_id, model_key, est_tokens, created_at)
      VALUES (${source}, 'reservation-1', 'model-a', 10, ${new Date().toISOString()})
    `.execute(session.kysely);

    await clearPostgresOrg(session.kysely, source);

    const remaining = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
      FROM model_quota_reservations
      WHERE org_id = ${source}
    `.execute(session.kysely);
    expect(remaining.rows[0]?.count).toBe(0);
    expect(await countTargetRows(session.kysely, 'orgs', 'id', source)).toBe(0);
  });

  test('cleanup leaves identity memberships for the org in place', async () => {
    const source = addOrg('cleanup-identity');
    const userId = uniqueId('cleanup-user');
    const now = new Date().toISOString();
    await seedOrg(session.kysely, source, 'Cleanup Identity');
    await sql`
      INSERT INTO users (id, login, name, password_hash, created_at, updated_at)
      VALUES (${userId}, ${userId}, 'Cleanup User', 'hash', ${now}, ${now})
    `.execute(session.kysely);
    await sql`
      INSERT INTO memberships (user_id, org_id, capabilities_json, updated_at)
      VALUES (${userId}, ${source}, '[]', ${now})
    `.execute(session.kysely);

    await clearPostgresOrg(session.kysely, source);

    const memberships = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count FROM memberships WHERE org_id = ${source}
    `.execute(session.kysely);
    expect(memberships.rows[0]?.count).toBe(1);

    await sql`DELETE FROM memberships WHERE org_id = ${source}`.execute(session.kysely);
    await sql`DELETE FROM users WHERE id = ${userId}`.execute(session.kysely);
  });

  test('replace clears Postgres-only org tables before importing', async () => {
    const source = addOrg('replace-source');
    const target = addOrg('replace-target');
    await seedOrg(session.kysely, source, 'Replace Source');
    await seedOrg(session.kysely, target, 'Replace Target');
    const artifactPath = join(workDir, 'replace.db');
    await writeOrgArtifact(session.kysely, source, artifactPath);
    await clearPostgresOrg(session.kysely, source);
    await sql`
      INSERT INTO model_quota_reservations
        (org_id, reservation_id, model_key, est_tokens, created_at)
      VALUES (${target}, 'reservation-target', 'model-a', 10, ${new Date().toISOString()})
    `.execute(session.kysely);

    const report = await session.kysely
      .transaction()
      .execute((transaction) =>
        readOrgArtifact(transaction, target, artifactPath, { replace: true }),
      );

    expect(report.orgId).toBe(target);
    const remaining = await sql<{ count: number }>`
      SELECT COUNT(*)::int AS count
      FROM model_quota_reservations
      WHERE org_id = ${target}
    `.execute(session.kysely);
    expect(remaining.rows[0]?.count).toBe(0);
  });
});

function addOrg(label: string): string {
  const orgId = uniqueId(label);
  createdOrgIds.push(orgId);
  return orgId;
}
