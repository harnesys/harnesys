import { Database } from 'bun:sqlite';
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import type { OrgDB } from '../../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../../persistence/sqlite/bun-sqlite-dialect.ts';
import { storeEmbedding, storeEmbeddingFailure } from './org-semantic-index.ts';

const sqlite = new Database(':memory:');
sqlite.exec(`
  CREATE TABLE memory_facts (
    id TEXT NOT NULL,
    org_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    promoted_at TEXT,
    embedding BLOB,
    embedding_model TEXT,
    embed_error TEXT,
    PRIMARY KEY (org_id, id)
  )
`);
const db = createBunSqliteKysely<OrgDB>(sqlite);
const insert = sqlite.prepare('INSERT INTO memory_facts (id, org_id, agent_name) VALUES (?, ?, ?)');

beforeEach(() => {
  sqlite.exec('DELETE FROM memory_facts');
  insert.run('shared-id', 'org-a', 'agent-a');
  insert.run('shared-id', 'org-b', 'agent-b');
});

afterAll(() => sqlite.close());

async function rowOf(orgId: string) {
  return db
    .selectFrom('memory_facts')
    .select(['embedding', 'embedding_model', 'embed_error'])
    .where('org_id', '=', orgId)
    .where('id', '=', 'shared-id')
    .executeTakeFirstOrThrow();
}

describe('memory fact embedding writes', () => {
  test('storeEmbedding updates only the owning org and agent', async () => {
    await storeEmbedding(
      db,
      { orgId: 'org-a', agentName: 'agent-a' },
      'shared-id',
      [1, 2],
      'model-a',
    );

    const owner = await rowOf('org-a');
    const foreign = await rowOf('org-b');
    expect(owner.embedding_model).toBe('model-a');
    expect(owner.embedding).not.toBeNull();
    expect(foreign.embedding).toBeNull();
    expect(foreign.embedding_model).toBeNull();
  });

  test('storeEmbeddingFailure clears only the owning org and agent', async () => {
    await storeEmbedding(
      db,
      { orgId: 'org-b', agentName: 'agent-b' },
      'shared-id',
      [3, 4],
      'model-b',
    );
    await storeEmbeddingFailure(
      db,
      { orgId: 'org-b', agentName: 'agent-b' },
      'shared-id',
      new Error('provider down'),
    );

    const owner = await rowOf('org-b');
    const foreign = await rowOf('org-a');
    expect(owner.embedding).toBeNull();
    expect(owner.embedding_model).toBeNull();
    expect(owner.embed_error).toBe('provider down');
    expect(foreign.embedding).toBeNull();
    expect(foreign.embedding_model).toBeNull();
    expect(foreign.embed_error).toBeNull();
  });
});
