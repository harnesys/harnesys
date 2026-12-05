import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { AppConfigSchema } from '../../../config.schema.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import {
  invalidateOrgSqliteCache,
  type OrgSqliteHandle,
  openOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import {
  RecordingLogger,
  sessionOfOrg,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { knowledgeChunkId } from './knowledge-index-file.ts';
import { KnowledgeIndexRepo } from './knowledge-index-repo.ts';
import { KnowledgeIndexer } from './knowledge-indexer.ts';

const ORG_ID = 'org-knowledge-repo';
const ORG_OTHER = 'org-other';

function configAt(home: string): AppConfig {
  return AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    harnesys: { home },
  });
}

describe('KnowledgeIndexRepo on SQLite', () => {
  let home = '';
  let project = '';
  let layout: HostFsLayoutAdapter;
  let handle: OrgSqliteHandle;
  let repo: KnowledgeIndexRepo;

  function setup(): void {
    home = mkdtempSync(join(tmpdir(), 'harnesys-knowledge-repo-'));
    project = mkdtempSync(join(tmpdir(), 'harnesys-knowledge-project-'));
    layout = new HostFsLayoutAdapter(configAt(home));
    handle = openOrgSqlite(layout, ORG_ID);
    bindOrgTransactions(
      new OrgTransactionStore(new SqlitePersistenceProvider(layout), new RecordingLogger()),
    );
    repo = new KnowledgeIndexRepo(sessionOfOrg(handle, ORG_ID));
  }

  afterEach(() => {
    unbindOrgTransactions();
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
      invalidateOrgSqliteCache(layout, ORG_OTHER);
    }
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
    if (project) {
      rmSync(project, { recursive: true, force: true });
    }
    home = '';
    project = '';
  });

  test('stores roots, files, settings and index state per org', async () => {
    setup();
    await repo.upsertRoot({ orgId: ORG_ID, sourceId: 'src-1', path: 'docs', enabled: true });
    await repo.upsertRoot({ orgId: ORG_ID, sourceId: 'src-1', path: 'docs', enabled: false });
    expect(await repo.listRoots('src-1')).toEqual([
      { sourceId: 'src-1', path: 'docs', enabled: false },
    ]);

    await repo.upsertFile({
      sourceId: 'src-1',
      uri: 'docs/guide.md',
      status: 'indexed',
      contentHash: 'hash',
      chunkCount: 2,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(await repo.getFile('src-1', 'docs/guide.md')).toMatchObject({
      status: 'indexed',
      chunkCount: 2,
    });
    expect(await repo.countFilesByStatus('src-1')).toEqual({
      pending: 0,
      indexed: 1,
      skipped: 0,
      error: 0,
    });

    const settings = await repo.putSettings('src-1', {
      entireSource: true,
      backend: 'vector',
      embedProvider: 'openai',
      embedModel: 'text-embedding-3-small',
      watchEnabled: true,
    });
    expect(settings).toMatchObject({
      entireSource: true,
      backend: 'vector',
      watchEnabled: true,
    });
    expect(await repo.getSettingsOrDefault('src-1')).toMatchObject({
      entireSource: true,
      backend: 'vector',
    });

    await repo.upsertState('src-1', {
      status: 'running',
      phase: 'scan',
      total: 3,
      processed: 1,
      startedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(await repo.getState('src-1')).toMatchObject({
      status: 'running',
      phase: 'scan',
      total: 3,
      processed: 1,
    });
    expect((await repo.finishState('src-1', { status: 'idle', phase: null })).status).toBe('idle');
    expect((await repo.finishState('src-1', { status: 'error' })).status).toBe('idle');

    await repo.deleteRoot('src-1', 'docs');
    expect(await repo.listRoots('src-1')).toEqual([]);
  });

  test('keeps FTS hits org-scoped', async () => {
    setup();
    const rows = [
      {
        id: knowledgeChunkId(ORG_ID, 'src-1', 'docs/guide.md', 0, 'alpha beta'),
        sourceId: 'src-1',
        uri: 'docs/guide.md',
        title: 'guide.md',
        text: 'alpha beta',
        embedding: null,
        embedModel: null,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    await repo.insertChunks(rows);
    const otherRepo = new KnowledgeIndexRepo(
      sessionOfOrg(openOrgSqlite(layout, ORG_OTHER), ORG_OTHER),
    );
    await otherRepo.insertChunks(
      rows.map((row) => ({
        ...row,
        id: knowledgeChunkId('org-other', 'src-1', 'docs/guide.md', 1, 'alpha gamma'),
        text: 'alpha gamma',
      })),
    );

    const hits = await repo.searchFts('src-1', 'alpha', 10);
    expect(hits.map((hit) => hit.id)).toEqual(rows.slice(0, 1).map((row) => row.id));
    expect(await repo.countChunks('src-1')).toBe(1);
    expect(await otherRepo.countChunks('src-1')).toBe(1);
  });

  test('marks chunks without expected vectors as stale and reports missing vectors', async () => {
    setup();
    await repo.putSettings('src-1', {
      entireSource: true,
      backend: 'vector',
      embedProvider: 'test',
      embedModel: 'embed',
    });
    const indexer = new KnowledgeIndexer(repo, {
      resolveProjectPath: async () => project,
      listEnabledRoots: async () => ['.'],
      embeddings: {
        available: async () => true,
        configuredModelRef: () => ({ provider: 'test', model: 'embed' }),
        embed: async () => [[1, 0]],
      },
    });
    expect((await indexer.getState('src-1')).stale).toBe(false);

    const row = {
      id: knowledgeChunkId(ORG_ID, 'src-1', 'docs/guide.md', 0, 'vector chunk'),
      sourceId: 'src-1',
      uri: 'docs/guide.md',
      title: 'guide.md',
      text: 'vector chunk',
      embedding: null,
      embedModel: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    await repo.insertChunks([row]);

    expect((await indexer.getState('src-1')).stale).toBe(true);
    await expect(
      repo.searchVector('src-1', 5, { embedding: [1, 0], embedRef: 'test/embed' }),
    ).rejects.toThrow('no vectors');

    await repo.insertChunks([{ ...row, embedding: [1, 0], embedModel: 'test/embed' }]);
    expect((await indexer.getState('src-1')).stale).toBe(false);
    expect(
      await repo.searchVector('src-1', 5, { embedding: [1, 0], embedRef: 'test/embed' }),
    ).toHaveLength(1);
  });

  test('upserts concurrent duplicate chunks without duplicates', async () => {
    setup();
    const rows = [0, 1, 2].map((index) => ({
      id: knowledgeChunkId(ORG_ID, 'src-1', 'docs/guide.md', index, `chunk ${index}`),
      sourceId: 'src-1',
      uri: 'docs/guide.md',
      title: 'guide.md',
      text: `chunk ${index}`,
      embedding: null,
      embedModel: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    await Promise.all([repo.insertChunks(rows), repo.insertChunks(rows)]);
    expect(await repo.countChunks('src-1')).toBe(3);
  });

  test('reindex is idempotent and searchable', async () => {
    setup();
    mkdirSync(join(project, 'docs'), { recursive: true });
    writeFileSync(
      join(project, 'docs', 'guide.md'),
      '# Guide\n\nknowledge indexing keeps the same chunks on every pass.\n',
    );
    const indexer = new KnowledgeIndexer(repo, {
      resolveProjectPath: async () => project,
      listEnabledRoots: async () => ['.'],
    });

    await indexer.reindexAndWait('src-1');
    const first = await repo.countChunks('src-1');
    expect(first).toBeGreaterThan(0);
    expect((await repo.getState('src-1')).status).toBe('idle');

    await indexer.reindexAndWait('src-1');
    expect(await repo.countChunks('src-1')).toBe(first);
    expect((await repo.countFilesByStatus('src-1')).indexed).toBe(1);
    const hits = await repo.searchFts('src-1', 'indexing', 5);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.uri).toBe('docs/guide.md');
  });
});
