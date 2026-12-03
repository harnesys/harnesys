import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from 'kysely';
import { Pool } from 'pg';
import { AppConfigSchema } from '../../../config.schema.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { encodeEmbedding } from '../knowledge/embedding-vec.ts';
import { NodeRepositoryAdapter } from '../org-sqlite/node-repository.adapter.ts';
import { rebuildVectorsFromChunks } from '../persistence/knowledge/knowledge-vector-rebuild.ts';
import { OrgDbAdapter } from '../persistence/org-db.adapter.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { readOrgArtifact } from './org-artifact-reader.ts';
import { writeOrgArtifact } from './org-artifact-writer.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function adapterFor(
  provider: PostgresPersistenceProvider,
  layout: FakeLayout,
  hostId: string,
  hostName: string,
): OrgDbAdapter {
  const machineConfig: MachineConfigPort = {
    get: () => ({ id: hostId, name: hostName, listen: '127.0.0.1:0', token: 'token' }),
    set: () => undefined,
  };
  return new OrgDbAdapter(
    layout,
    machineConfig,
    provider,
    new OrgTransactionStore(provider, new RecordingLogger()),
    new NodeRepositoryAdapter(layout, provider),
    new RecordingLogger(),
  );
}

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function schemaUrl(base: string, schema: string): string {
  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.toString();
}

describePostgres('org artifact host rebind on Postgres', () => {
  const schema = `harnesys_org_rebind_${crypto.randomUUID().replaceAll('-', '')}`;
  let admin: Pool;
  let provider: PostgresPersistenceProvider;

  beforeAll(async () => {
    admin = new Pool({ connectionString: DATABASE_URL });
    await admin.query(`CREATE SCHEMA ${quoteIdent(schema)}`);
    provider = new PostgresPersistenceProvider(
      AppConfigSchema.parse({
        server: {},
        app: { name: 'Harnesys', version: 'test' },
        storage: { mode: '', databaseUrl: schemaUrl(DATABASE_URL, schema) },
      }),
    );
  });

  afterAll(async () => {
    await provider?.onModuleDestroy();
    await admin?.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
    await admin?.end();
  });

  test('import rebinds the source relay to the target host before bootstrap', async () => {
    const source = uniqueId('rebind-source');
    const target = uniqueId('rebind-target');
    const now = new Date().toISOString();
    const session = await provider.openOrg(source);
    const db = session.kysely;
    await sql`
      INSERT INTO orgs (id, name, created_at, updated_at)
      VALUES (${source}, 'Source', ${now}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO nodes (org_id, id, name, role, status, enrolled_at)
      VALUES
        (${source}, 'source-relay', 'spec-host', 'relay', 'online', ${now}),
        (${source}, 'worker-1', 'Worker One', 'worker', 'online', ${now})
    `.execute(db);
    await sql`
      INSERT INTO sources
        (id, org_id, name, distribution_json, availability_json, created_at, updated_at)
      VALUES (
        'src-host', ${source}, 'Host Source',
        ${JSON.stringify({ kind: 'host-bound', hostId: 'source-relay' })},
        ${JSON.stringify({ hostIds: ['source-relay'] })},
        ${now}, ${now}
      )
    `.execute(db);
    await sql`
      INSERT INTO source_materializations
        (org_id, source_id, host_id, origin, local_path, state, updated_at)
      VALUES (${source}, 'src-host', 'source-relay', 'host', '/data/workspace/src-host', 'ready', ${now})
    `.execute(db);
    await sql`
      INSERT INTO source_materialization_projections
        (org_id, source_id, host_id, state, revision, last_confirmed_at)
      VALUES (${source}, 'src-host', 'source-relay', 'ready', 1, ${now})
    `.execute(db);
    await sql`
      INSERT INTO repository_worktrees
        (id, org_id, source_id, host_id, branch, state, operation_id, created_at, updated_at)
      VALUES ('wt-1', ${source}, 'src-host', 'source-relay', 'main', 'ready', 'op-1', ${now}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO permission_rules
        (id, org_id, host_id, kind, pattern, effect, created_at, updated_at)
      VALUES ('rule-1', ${source}, 'source-relay', 'fs-path', '/data/workspace/*', 'allow', ${now}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO execution_profiles
        (id, org_id, name, system, normalized_name, isolation, created_at, updated_at)
      VALUES ('profile-1', ${source}, 'Imported', false, 'imported', 'host', ${now}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO execution_profile_nodes (profile_id, node_id, org_id, created_at)
      VALUES ('profile-1', 'source-relay', ${source}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO event_claims (run_id, org_id, node_id, lease_until, token)
      VALUES ('claim-run', ${source}, 'source-relay', ${now}, 'token')
    `.execute(db);
    await sql`
      INSERT INTO source_write_leases (org_id, source_id, run_id, node_id, expires_at)
      VALUES (${source}, 'src-host', 'lease-run', 'source-relay', ${now})
    `.execute(db);

    const layout = new FakeLayout();
    const artifactPath = `${layout.root}/rebind.db`;
    await writeOrgArtifact(db, source, artifactPath);
    await session.kysely
      .transaction()
      .execute((transaction) => readOrgArtifact(transaction, target, artifactPath));

    const orgDb = adapterFor(provider, layout, 'target-host', 'spec-host');
    await orgDb.bootstrapForImport(target, 'Target');

    const nodes = await sql<{ id: string; name: string; role: string }>`
      SELECT id, name, role FROM nodes WHERE org_id = ${target} ORDER BY id
    `.execute(db);
    expect(nodes.rows).toEqual([
      { id: 'target-host', name: 'spec-host', role: 'relay' },
      { id: 'worker-1', name: 'Worker One', role: 'worker' },
    ]);

    const sources = await sql<{ distribution_json: string; availability_json: string }>`
      SELECT distribution_json, availability_json FROM sources
      WHERE org_id = ${target} AND id = 'src-host'
    `.execute(db);
    expect(JSON.parse(sources.rows[0]?.distribution_json ?? '{}')).toEqual({
      kind: 'host-bound',
      hostId: 'target-host',
    });
    expect(JSON.parse(sources.rows[0]?.availability_json ?? '{}')).toEqual({
      hostIds: ['target-host'],
    });

    const materialization = await sql<{ host_id: string; local_path: string | null }>`
      SELECT host_id, local_path FROM source_materializations
      WHERE org_id = ${target} AND source_id = 'src-host'
    `.execute(db);
    expect(materialization.rows).toEqual([
      { host_id: 'target-host', local_path: '/data/workspace/src-host' },
    ]);
    const projection = await sql<{ host_id: string }>`
      SELECT host_id FROM source_materialization_projections
      WHERE org_id = ${target} AND source_id = 'src-host'
    `.execute(db);
    expect(projection.rows).toEqual([{ host_id: 'target-host' }]);
    const worktree = await sql<{ host_id: string }>`
      SELECT host_id FROM repository_worktrees WHERE org_id = ${target}
    `.execute(db);
    expect(worktree.rows).toEqual([{ host_id: 'target-host' }]);
    const rule = await sql<{ host_id: string }>`
      SELECT host_id FROM permission_rules WHERE org_id = ${target}
    `.execute(db);
    expect(rule.rows).toEqual([{ host_id: 'target-host' }]);
    const profileNode = await sql<{ node_id: string }>`
      SELECT node_id FROM execution_profile_nodes WHERE org_id = ${target}
    `.execute(db);
    expect(profileNode.rows).toEqual([{ node_id: 'target-host' }]);
    const transient = await sql<{ claims: number; leases: number }>`
      SELECT
        (SELECT COUNT(*)::int FROM event_claims WHERE org_id = ${target}) AS claims,
        (SELECT COUNT(*)::int FROM source_write_leases WHERE org_id = ${target}) AS leases
    `.execute(db);
    expect(transient.rows[0]).toEqual({ claims: 0, leases: 0 });
  });

  test('promotes an existing target worker node to relay during import', async () => {
    const org = uniqueId('rebind-worker-target');
    const now = new Date().toISOString();
    const db = (await provider.openOrg(org)).kysely;
    await sql`
      INSERT INTO orgs (id, name, created_at, updated_at)
      VALUES (${org}, 'Worker Target', ${now}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO nodes (org_id, id, name, role, token_hash, status, enrolled_at)
      VALUES
        (${org}, 'target-host', 'target-worker', 'worker', 'worker-token', 'offline', ${now}),
        (${org}, 'worker-1', 'Worker One', 'worker', NULL, 'offline', ${now}),
        (${org}, 'source-relay', 'old-host', 'relay', 'relay-token', 'online', ${now})
    `.execute(db);
    await sql`
      INSERT INTO sources
        (id, org_id, name, distribution_json, availability_json, created_at, updated_at)
      VALUES (
        'src-host', ${org}, 'Host Source',
        ${JSON.stringify({ kind: 'host-bound', hostId: 'source-relay' })},
        ${JSON.stringify({ hostIds: ['source-relay'] })},
        ${now}, ${now}
      )
    `.execute(db);
    await sql`
      INSERT INTO source_materializations
        (org_id, source_id, host_id, origin, local_path, state, updated_at)
      VALUES (${org}, 'src-host', 'source-relay', 'host', '/data/workspace/src-host', 'ready', ${now})
    `.execute(db);

    const orgDb = adapterFor(provider, new FakeLayout(), 'target-host', 'spec-host');
    await orgDb.bootstrapForImport(org, 'Worker Target');

    const nodes = await sql<{
      id: string;
      name: string;
      role: string;
      token_hash: string | null;
    }>`
      SELECT id, name, role, token_hash FROM nodes WHERE org_id = ${org} ORDER BY id
    `.execute(db);
    expect(nodes.rows).toEqual([
      { id: 'target-host', name: 'spec-host', role: 'relay', token_hash: null },
      { id: 'worker-1', name: 'Worker One', role: 'worker', token_hash: null },
    ]);
    const source = await sql<{ distribution_json: string; availability_json: string }>`
      SELECT distribution_json, availability_json FROM sources
      WHERE org_id = ${org} AND id = 'src-host'
    `.execute(db);
    expect(JSON.parse(source.rows[0]?.distribution_json ?? '{}')).toEqual({
      kind: 'host-bound',
      hostId: 'target-host',
    });
    expect(JSON.parse(source.rows[0]?.availability_json ?? '{}')).toEqual({
      hostIds: ['target-host'],
    });
    const materialization = await sql<{ host_id: string }>`
      SELECT host_id FROM source_materializations
      WHERE org_id = ${org} AND source_id = 'src-host'
    `.execute(db);
    expect(materialization.rows).toEqual([{ host_id: 'target-host' }]);
  });

  test('suffixes the self-node name when a worker holds the host name', async () => {
    const org = uniqueId('rebind-worker-name');
    const now = new Date().toISOString();
    const db = (await provider.openOrg(org)).kysely;
    await sql`
      INSERT INTO orgs (id, name, created_at, updated_at)
      VALUES (${org}, 'Worker Name', ${now}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO nodes (org_id, id, name, role, token_hash, status, enrolled_at)
      VALUES (${org}, 'worker-1', 'spec-host', 'worker', NULL, 'offline', ${now})
    `.execute(db);

    const orgDb = adapterFor(provider, new FakeLayout(), 'target-host', 'spec-host');
    await orgDb.bootstrapForImport(org, 'Worker Name');

    const nodes = await sql<{ id: string; name: string; role: string }>`
      SELECT id, name, role FROM nodes WHERE org_id = ${org} ORDER BY id
    `.execute(db);
    expect(nodes.rows).toEqual([
      { id: 'target-host', name: 'spec-host (target-h)', role: 'relay' },
      { id: 'worker-1', name: 'spec-host', role: 'worker' },
    ]);
  });

  test('rebuilds knowledge vectors from imported chunk embeddings', async () => {
    const org = uniqueId('vector-rebuild');
    const now = new Date().toISOString();
    const session = await provider.openOrg(org);
    const db = session.kysely;
    await sql`
      INSERT INTO orgs (id, name, created_at, updated_at)
      VALUES (${org}, 'Vector', ${now}, ${now})
    `.execute(db);
    await sql`
      INSERT INTO knowledge_settings (org_id, source_id, backend, updated_at)
      VALUES (${org}, 'src-vector', 'vector', ${now})
    `.execute(db);
    await sql`
      INSERT INTO knowledge_chunks
        (id, org_id, source_id, uri, text, embedding, embed_model, updated_at)
      VALUES
        ('chunk-1', ${org}, 'src-vector', 'docs/a.md', 'text', ${encodeEmbedding([0.25, 0.5])}, 'embed', ${now}),
        ('chunk-2', ${org}, 'src-vector', 'docs/b.md', 'text', NULL, 'embed', ${now})
    `.execute(db);

    const report = await rebuildVectorsFromChunks(db, org);
    expect(report).toEqual({ rebuilt: 1, missing: 1 });

    const vectors = await sql<{ chunk_id: string; model_ref: string; dim: number }>`
      SELECT chunk_id, model_ref, dim FROM knowledge_vectors WHERE org_id = ${org}
    `.execute(db);
    expect(vectors.rows).toEqual([{ chunk_id: 'chunk-1', model_ref: 'embed', dim: 2 }]);
  });
});
