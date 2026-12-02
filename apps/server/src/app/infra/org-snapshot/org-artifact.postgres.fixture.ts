import type { Database } from 'bun:sqlite';
import { type Kysely, sql } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { clearPostgresOrg } from './org-artifact-reader.ts';

export async function seedOrg(db: Kysely<OrgDB>, orgId: string, name: string): Promise<void> {
  await clearPostgresOrg(db, orgId);
  const now = new Date().toISOString();
  await db
    .insertInto('orgs')
    .values({ id: orgId, name, created_at: now, updated_at: now })
    .execute();
  await db
    .insertInto('agents')
    .values([
      {
        org_id: orgId,
        id: 'agent-1',
        name: 'Agent One',
        role: 'worker',
        instructions: 'first',
        model: 'model-a',
        level: 'top',
        placement: '{"prefer":"any"}',
        status: 'active',
        created_at: now,
        updated_at: now,
      },
      {
        org_id: orgId,
        id: 'agent-2',
        name: 'Agent Two',
        role: 'worker',
        instructions: 'second',
        model: 'model-b',
        level: 'top',
        placement: '{"prefer":"any"}',
        status: 'active',
        created_at: now,
        updated_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('issue_boards')
    .values({
      id: 'board-1',
      org_id: orgId,
      name: 'Board',
      description: '',
      color: '#6366f1',
      icon: 'kanban-square',
      status: 'active',
      archived_at: null,
      created_at: now,
      updated_at: now,
    })
    .execute();
  await db
    .insertInto('issues')
    .values([
      {
        id: 'issue-1',
        org_id: orgId,
        board_id: 'board-1',
        title: 'Issue One',
        description: '',
        status_key: 'todo',
        priority: 3,
        type: 'task',
        labels: '[]',
        fire_trail: '[]',
        created_at: now,
        updated_at: now,
      },
      {
        id: 'issue-2',
        org_id: orgId,
        board_id: 'board-1',
        title: 'Issue Two',
        description: '',
        status_key: 'todo',
        priority: 3,
        type: 'task',
        labels: '[]',
        parent_issue_id: 'issue-1',
        fire_trail: '[]',
        created_at: now,
        updated_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('threads')
    .values([
      {
        id: 'thread-1',
        org_id: orgId,
        title: 'Thread One',
        issue_id: 'issue-1',
        auto_reply_agent_id: 'agent-1',
        created_at: now,
        updated_at: now,
        last_read_at: now,
      },
      {
        id: 'thread-2',
        org_id: orgId,
        title: 'Thread Two',
        parent_thread_id: 'thread-1',
        auto_reply_agent_id: 'agent-2',
        created_at: now,
        updated_at: now,
        last_read_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('runs')
    .values([
      {
        run_id: 'run-1',
        org_id: orgId,
        thread_id: 'thread-1',
        agent_id: 'agent-1',
        agent_name: 'Agent One',
        status: 'queued',
        created_at: now,
        updated_at: now,
      },
      {
        run_id: 'run-2',
        org_id: orgId,
        thread_id: 'thread-2',
        agent_id: 'agent-2',
        agent_name: 'Agent Two',
        status: 'queued',
        created_at: now,
        updated_at: now,
      },
    ])
    .execute();
  await db
    .insertInto('run_events')
    .values({
      org_id: orgId,
      thread_id: 'thread-1',
      thread_seq: 1,
      run_id: 'run-1',
      seq: 1,
      type: 'message',
      timestamp: 1,
    })
    .execute();
  await db
    .insertInto('nodes')
    .values({
      org_id: orgId,
      id: 'node-1',
      name: 'Node One',
      role: 'relay',
      status: 'online',
      enrolled_at: now,
      docker_available: true,
    })
    .execute();
  await db
    .insertInto('llm_providers')
    .values({
      org_id: orgId,
      id: 'provider-1',
      name: 'Provider One',
      driver: 'openai',
      headers: '{}',
      enabled: false,
      created_at: now,
      updated_at: now,
    })
    .execute();
  await db
    .insertInto('knowledge_chunks')
    .values({
      id: `${orgId}-chunk-1`,
      org_id: orgId,
      source_id: 'source-1',
      uri: 'docs/one.md',
      text: 'knowledge text',
      embedding: Buffer.from([1, 2, 3]),
      updated_at: now,
    })
    .execute();
  await db
    .insertInto('secrets')
    .values({
      org_id: orgId,
      key: 'secret-one',
      ciphertext: Buffer.from([4, 5]),
      iv: Buffer.from([6]),
      tag: Buffer.from([7]),
      created_at: now,
      updated_at: now,
    })
    .execute();
}

export function tableCounts(artifact: Database): Map<string, number> {
  const counts = new Map<string, number>();
  const tables = artifact
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  for (const table of tables) {
    if (table.name.includes('knowledge_chunks_fts')) {
      continue;
    }
    const row = artifact.query(`SELECT COUNT(*) AS count FROM "${table.name}"`).get() as {
      count: number;
    };
    counts.set(table.name, row.count);
  }
  return counts;
}

export async function countTargetRows(
  db: Kysely<OrgDB>,
  table: string,
  scope: string,
  orgId: string,
): Promise<number> {
  const result = await sql<{ count: number }>`
    SELECT COUNT(*)::int AS count
    FROM ${sql.table(table)}
    WHERE ${sql.ref(scope)} = ${orgId}
  `.execute(db);
  return result.rows[0]?.count ?? 0;
}
