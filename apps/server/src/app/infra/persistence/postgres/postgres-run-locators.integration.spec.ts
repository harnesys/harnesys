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

describePostgres('Postgres run thread locator migration', () => {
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

  test('backfills start, end, and root locators and a second pass is a no-op', async () => {
    const org = uniqueId('locators');
    orgIds.push(org);
    const threadId = uniqueId('thread');
    await insertThread(node.threads, org, threadId);
    const session = await node.provider.openOrg(org);
    const now = new Date().toISOString();
    const runs = [
      { runId: 'root', status: 'completed', parentRunId: null },
      { runId: 'child', status: 'running', parentRunId: 'root' },
      { runId: 'grand', status: 'completed', parentRunId: 'child' },
      { runId: 'orphan', status: 'failed', parentRunId: 'missing' },
    ];
    for (const run of runs) {
      await session.kysely
        .insertInto('runs')
        .values({
          run_id: run.runId,
          org_id: org,
          thread_id: threadId,
          agent_name: 'agent-1',
          status: run.status,
          parent_run_id: run.parentRunId,
          created_at: now,
          updated_at: now,
        })
        .execute();
    }
    const events = [
      { threadSeq: 1, runId: 'root' },
      { threadSeq: 2, runId: 'root' },
      { threadSeq: 3, runId: 'root' },
      { threadSeq: 4, runId: 'child' },
      { threadSeq: 5, runId: 'orphan' },
    ];
    for (const event of events) {
      await session.kysely
        .insertInto('run_events')
        .values({
          org_id: org,
          thread_id: threadId,
          thread_seq: event.threadSeq,
          run_id: event.runId,
          seq: event.threadSeq,
          type: 'user',
          timestamp: Date.now(),
          conversational: 0,
        })
        .execute();
    }

    const migration = ORG_SCHEMA_MIGRATIONS.find(
      (entry) => entry.version === '0056_run_thread_locators',
    );
    expect(migration).toBeDefined();
    const applyLocators = async (): Promise<void> => {
      for (const statement of migration?.statements ?? []) {
        await sql.raw(statement).execute(session.kysely);
      }
    };
    const readLocators = async () =>
      session.kysely
        .selectFrom('runs')
        .select(['run_id', 'start_thread_seq', 'end_thread_seq', 'root_run_id'])
        .where('org_id', '=', org)
        .orderBy('run_id')
        .execute();

    await applyLocators();
    const first = await readLocators();
    expect(first).toEqual([
      { run_id: 'child', start_thread_seq: 4, end_thread_seq: null, root_run_id: 'root' },
      { run_id: 'grand', start_thread_seq: 0, end_thread_seq: null, root_run_id: 'root' },
      { run_id: 'orphan', start_thread_seq: 5, end_thread_seq: 5, root_run_id: 'orphan' },
      { run_id: 'root', start_thread_seq: 1, end_thread_seq: 3, root_run_id: 'root' },
    ]);
    await applyLocators();
    expect(await readLocators()).toEqual(first);
  });
});
