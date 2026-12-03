import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { AppConfigSchema } from '../../../config.schema.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { invalidateOrgSqliteCache, openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import {
  providerAt,
  uniqueId,
} from '../persistence/postgres/postgres-persistence-provider.fixture.ts';
import type { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import { sessionOfOrg } from '../persistence/sqlite/persistence-session.fixture.ts';
import { runRuntimePromptInfo } from '../runtime/runtime-prompt.ts';
import { knowledgeChunkId } from './knowledge-index-file.ts';
import { KnowledgeIndexRepo } from './knowledge-index-repo.ts';
import { KnowledgeIndexer } from './knowledge-indexer.ts';
import {
  FakeMachineConfig,
  FakeMaterializations,
  FakeSources,
  KNOWLEDGE_HOST_ID,
  KNOWLEDGE_SOURCE_ID,
  RepoKnowledgeStore,
} from './knowledge-postgres.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function sqliteConfigAt(home: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    harnesys: { home },
  });
}

function corpus(orgId: string) {
  const chunks = [
    ['docs/guide.md', 0, 'knowledge indexing keeps chunks stable'],
    ['docs/search.md', 0, 'postgres search indexes knowledge'],
    ['notes/other.md', 0, 'unrelated material'],
  ] as const;
  return chunks.map(([uri, index, text]) => ({
    id: knowledgeChunkId(orgId, KNOWLEDGE_SOURCE_ID, uri, index, text),
    sourceId: KNOWLEDGE_SOURCE_ID,
    uri,
    title: uri.split('/').pop() ?? uri,
    text,
    embedding: null,
    embedModel: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
  }));
}

describePostgres('knowledge on Postgres', () => {
  const createdOrgIds: string[] = [];
  const sqliteOrgIds: string[] = [];
  let provider: PostgresPersistenceProvider;
  let sqliteHome = '';
  let sqliteLayout: HostFsLayoutAdapter;

  async function createOrg(label: string): Promise<string> {
    const orgId = uniqueId(label);
    createdOrgIds.push(orgId);
    const now = new Date().toISOString();
    await (await provider.openOrg(orgId)).kysely
      .insertInto('orgs')
      .values({ id: orgId, name: orgId, created_at: now, updated_at: now })
      .execute();
    return orgId;
  }

  async function repoFor(orgId: string): Promise<KnowledgeIndexRepo> {
    return new KnowledgeIndexRepo(await provider.openOrg(orgId));
  }

  beforeAll(async () => {
    provider = providerAt(DATABASE_URL);
    await provider.openOrg(uniqueId('migrations'));
    sqliteHome = mkdtempSync(join(tmpdir(), 'harnesys-knowledge-pg-'));
    sqliteLayout = new HostFsLayoutAdapter(sqliteConfigAt(sqliteHome));
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      const session = await provider.openOrg(createdOrgIds[0] ?? '');
      await session.kysely.deleteFrom('orgs').where('id', 'in', createdOrgIds).execute();
    }
    for (const orgId of sqliteOrgIds) {
      invalidateOrgSqliteCache(sqliteLayout, orgId);
    }
    await provider.onModuleDestroy();
    rmSync(sqliteHome, { recursive: true, force: true });
  });

  test('stores knowledge rows and keeps chunks org-scoped', async () => {
    const orgId = await createOrg('crud');
    const repo = await repoFor(orgId);
    await repo.upsertRoot({ orgId, sourceId: KNOWLEDGE_SOURCE_ID, path: 'docs' });
    expect(await repo.listRoots(KNOWLEDGE_SOURCE_ID)).toEqual([
      { sourceId: KNOWLEDGE_SOURCE_ID, path: 'docs', enabled: true },
    ]);
    await repo.upsertFile({
      sourceId: KNOWLEDGE_SOURCE_ID,
      uri: 'docs/guide.md',
      status: 'indexed',
      chunkCount: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    await repo.insertChunks(corpus(orgId));
    expect(await repo.countChunks(KNOWLEDGE_SOURCE_ID)).toBe(3);

    const otherOrg = await createOrg('crud-other');
    const otherRepo = await repoFor(otherOrg);
    await otherRepo.insertChunks(corpus(otherOrg));
    expect(await repo.searchFts(KNOWLEDGE_SOURCE_ID, 'knowledge', 10)).toHaveLength(2);
    expect(await otherRepo.searchFts(KNOWLEDGE_SOURCE_ID, 'knowledge', 10)).toHaveLength(2);
    expect(await repo.countChunks(KNOWLEDGE_SOURCE_ID)).toBe(3);
    expect(await otherRepo.countChunks(KNOWLEDGE_SOURCE_ID)).toBe(3);
  });

  test('matches SQLite FTS hits for the same corpus and query', async () => {
    const orgId = await createOrg('parity');
    const pgRepo = await repoFor(orgId);
    await pgRepo.insertChunks(corpus(orgId));

    const sqliteOrg = uniqueId('sqlite-parity');
    sqliteOrgIds.push(sqliteOrg);
    const sqliteHandle = openOrgSqlite(sqliteLayout, sqliteOrg);
    const sqliteRepo = new KnowledgeIndexRepo(sessionOfOrg(sqliteHandle, sqliteOrg));
    await sqliteRepo.insertChunks(corpus(sqliteOrg));

    const pgHits = await pgRepo.searchFts(KNOWLEDGE_SOURCE_ID, 'knowledge indexing', 10);
    const sqliteHits = await sqliteRepo.searchFts(KNOWLEDGE_SOURCE_ID, 'knowledge indexing', 10);
    expect(pgHits.map((hit) => hit.uri).sort()).toEqual(sqliteHits.map((hit) => hit.uri).sort());
    expect(pgHits.map((hit) => hit.uri).sort()).toEqual(['docs/guide.md', 'docs/search.md']);
  });

  test('upserts concurrent duplicate chunks without duplicates', async () => {
    const orgId = await createOrg('concurrent');
    const repo = await repoFor(orgId);
    const rows = corpus(orgId);
    await Promise.all([repo.insertChunks(rows), repo.insertChunks(rows)]);
    expect(await repo.countChunks(KNOWLEDGE_SOURCE_ID)).toBe(3);
  });

  test('round-trips pgvector embeddings and rejects foreign models', async () => {
    const orgId = await createOrg('vectors');
    const repo = await repoFor(orgId);
    await repo.insertChunks([
      {
        id: knowledgeChunkId(orgId, KNOWLEDGE_SOURCE_ID, 'docs/vector.md', 0, 'vector chunk'),
        sourceId: KNOWLEDGE_SOURCE_ID,
        uri: 'docs/vector.md',
        title: 'vector.md',
        text: 'vector chunk',
        embedding: [1, 0, 0],
        embedModel: 'test:embed',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(await repo.uriHasEmbeddings(KNOWLEDGE_SOURCE_ID, 'docs/vector.md')).toBe(true);
    const hits = await repo.searchVector(KNOWLEDGE_SOURCE_ID, 5, {
      embedding: [1, 0, 0],
      embedRef: 'test:embed',
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.uri).toBe('docs/vector.md');
    expect(hits[0]?.score).toBeCloseTo(1, 5);
    await expect(
      repo.searchVector(KNOWLEDGE_SOURCE_ID, 5, {
        embedding: [1, 0, 0],
        embedRef: 'other:embed',
      }),
    ).rejects.toThrow('different embed model');
  });

  test('reports chunks without vectors as stale and blocks a silent vector search', async () => {
    const orgId = await createOrg('missing-vectors');
    const repo = await repoFor(orgId);
    await repo.putSettings(KNOWLEDGE_SOURCE_ID, {
      entireSource: true,
      backend: 'vector',
      embedProvider: 'test',
      embedModel: 'embed',
    });
    await repo.insertChunks(corpus(orgId));

    const indexer = new KnowledgeIndexer(repo, {
      resolveProjectPath: async () => undefined,
      listEnabledRoots: async () => [],
      embeddings: {
        available: async () => true,
        configuredModelRef: () => ({ provider: 'test', model: 'embed' }),
        embed: async () => [[1, 0, 0]],
      },
    });
    expect((await indexer.getState(KNOWLEDGE_SOURCE_ID)).stale).toBe(true);

    await expect(
      repo.searchVector(KNOWLEDGE_SOURCE_ID, 5, {
        embedding: [1, 0, 0],
        embedRef: 'test/embed',
      }),
    ).rejects.toThrow('no vectors');
  });

  test('runtime prompt reads the Postgres index state', async () => {
    const orgId = await createOrg('runtime');
    const repo = await repoFor(orgId);
    await repo.putSettings(KNOWLEDGE_SOURCE_ID, {
      entireSource: true,
      backend: 'fts',
      watchEnabled: false,
    });
    await repo.upsertFile({
      sourceId: KNOWLEDGE_SOURCE_ID,
      uri: 'docs/guide.md',
      status: 'indexed',
      chunkCount: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    await repo.upsertState(KNOWLEDGE_SOURCE_ID, { status: 'idle', total: 1, processed: 1 });

    const info = await runRuntimePromptInfo(
      {
        orgId,
        machineConfig: new FakeMachineConfig(),
        sources: new FakeSources(),
        materializations: new FakeMaterializations(),
        knowledge: { store: new RepoKnowledgeStore(repo) },
      },
      {
        agent: { id: 'agent-1', sharedSourceIds: [KNOWLEDGE_SOURCE_ID] },
        runtime: {
          hostId: KNOWLEDGE_HOST_ID,
          primaryDirectory: '/tmp/knowledge-source',
          primaryKind: 'directory',
          threadDir: '/tmp/knowledge-source',
        },
      },
    );
    expect(info.sharedSources).toEqual([
      {
        name: 'knowledge source',
        path: '/tmp/knowledge-source',
        description: null,
        indexState: 'entire-source',
      },
    ]);
  });
});
