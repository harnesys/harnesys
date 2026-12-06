import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from 'kysely';
import { ORG_SCHEMA_MIGRATIONS } from './postgres-migrations.ts';
import {
  cleanupOrgs,
  insertThread,
  PostgresRuntimeNode,
  RUN_POSTGRES,
  uniqueId,
} from './postgres-run-path.fixture.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('Postgres delta event deletion migration', () => {
  const orgIds: string[] = [];
  let node: PostgresRuntimeNode;

  beforeAll(() => {
    node = new PostgresRuntimeNode();
  });

  afterAll(async () => {
    const session = await node.provider.openOrg('cleanup');
    await cleanupOrgs(session, orgIds);
    await node.close();
  });

  test('deletes delta rows, keeps block rows and queued users', async () => {
    const org = uniqueId('drop-deltas');
    orgIds.push(org);
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    await insertThread(node.threads, org, threadId);
    const session = await node.provider.openOrg(org);
    const now = new Date().toISOString();
    await session.kysely
      .insertInto('runs')
      .values({
        run_id: runId,
        org_id: org,
        thread_id: threadId,
        agent_name: 'agent-1',
        status: 'completed',
        created_at: now,
        updated_at: now,
      })
      .execute();
    const events = [
      { threadSeq: 1, type: 'user' },
      { threadSeq: 2, type: 'text-delta' },
      { threadSeq: 3, type: 'model.usage' },
      { threadSeq: 4, type: 'reasoning-delta' },
      { threadSeq: 5, type: 'tool' },
    ];
    for (const event of events) {
      await session.kysely
        .insertInto('run_events')
        .values({
          org_id: org,
          thread_id: threadId,
          thread_seq: event.threadSeq,
          run_id: runId,
          seq: event.threadSeq,
          type: event.type,
          timestamp: Date.now(),
        })
        .execute();
    }
    await session.kysely
      .insertInto('thread_message_queue')
      .values({
        item_id: uniqueId('queue'),
        org_id: org,
        thread_id: threadId,
        text: 'queued user',
        queued_at: now,
      })
      .execute();

    const migration = ORG_SCHEMA_MIGRATIONS.find(
      (entry) => entry.version === '0057_drop_delta_events',
    );
    expect(migration).toBeDefined();
    for (const statement of migration?.statements ?? []) {
      await sql.raw(statement).execute(session.kysely);
    }

    const rows = await session.kysely
      .selectFrom('run_events')
      .select(['type'])
      .where('org_id', '=', org)
      .where('thread_id', '=', threadId)
      .orderBy('thread_seq')
      .execute();
    expect(rows.map((row) => row.type)).toEqual(['user', 'model.usage', 'tool']);
    const queued = await session.kysely
      .selectFrom('thread_message_queue')
      .select('item_id')
      .where('org_id', '=', org)
      .where('thread_id', '=', threadId)
      .execute();
    expect(queued).toHaveLength(1);
  });
});
