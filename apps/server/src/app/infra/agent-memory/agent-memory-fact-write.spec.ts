import { Database } from 'bun:sqlite';
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { writeFact } from './agent-memory-fact-write.ts';

const sqlite = new Database(':memory:');
sqlite.exec(`
  CREATE TABLE memory_facts (
    id TEXT NOT NULL,
    org_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    text TEXT NOT NULL,
    importance INTEGER NOT NULL DEFAULT 5,
    updated_at TEXT NOT NULL,
    promoted_at TEXT,
    embedding BLOB,
    embedding_model TEXT,
    embed_error TEXT,
    PRIMARY KEY (org_id, id)
  )
`);
const db = createBunSqliteKysely<OrgDB>(sqlite);
const insert = sqlite.prepare(
  'INSERT INTO memory_facts (id, org_id, agent_name, text, updated_at) VALUES (?, ?, ?, ?, ?)',
);

beforeEach(() => {
  sqlite.exec('DELETE FROM memory_facts');
  insert.run('shared-id', 'org-a', 'agent-a', 'original-a', '2026-01-01T00:00:00.000Z');
  insert.run('shared-id', 'org-b', 'agent-b', 'original-b', '2026-01-01T00:00:00.000Z');
});

afterAll(() => sqlite.close());

async function rowOf(orgId: string) {
  return db
    .selectFrom('memory_facts')
    .select(['text', 'importance'])
    .where('org_id', '=', orgId)
    .where('id', '=', 'shared-id')
    .executeTakeFirstOrThrow();
}

describe('writeFact', () => {
  test('updates only the owning org when the same fact id exists in another org', async () => {
    const result = await writeFact(
      db,
      'org-a',
      'agent-a',
      {
        action: 'update',
        factId: 'shared-id',
        text: 'changed',
        scope: 'long',
        source: 'human',
        importance: 9,
      },
      undefined,
    );

    expect(result).toEqual({ factId: 'shared-id', action: 'updated', text: 'changed' });
    const owner = await rowOf('org-a');
    const foreign = await rowOf('org-b');
    expect(owner).toEqual({ text: 'changed', importance: 9 });
    expect(foreign).toEqual({ text: 'original-b', importance: 5 });
  });
});
