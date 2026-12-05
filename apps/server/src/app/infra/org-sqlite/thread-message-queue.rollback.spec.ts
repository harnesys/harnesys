import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  RecordingLogger,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';
import { enqueueThreadMessage } from './thread-message-queue.store.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';

interface RollbackHarness {
  sqlite: Database;
  provider: ReturnType<typeof sessionProvider>;
  transactions: OrgTransactionStore;
}

function setup(): RollbackHarness {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  sqlite
    .query(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(THREAD_ID, ORG_ID, 't', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session: OrgSession = {
    orgId: ORG_ID,
    dialect: 'sqlite',
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  const provider = sessionProvider(new Map([[ORG_ID, session]]));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  return {
    sqlite,
    provider,
    transactions,
  };
}

function threadState(harness: RollbackHarness): {
  seq: number;
  count: number;
  events: number;
  queued: number;
} {
  const thread = harness.sqlite
    .query('SELECT last_thread_seq, conversation_count FROM threads WHERE id = ?')
    .get(THREAD_ID) as { last_thread_seq: number; conversation_count: number };
  return {
    seq: thread.last_thread_seq,
    count: thread.conversation_count,
    events: countRows(harness, 'run_events'),
    queued: countRows(harness, 'thread_message_queue'),
  };
}

function countRows(harness: RollbackHarness, table: string): number {
  const row = harness.sqlite.query(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
    count: number;
  };
  return row.count;
}

describe('thread message queue enqueue atomicity', () => {
  afterEach(() => {
    unbindOrgTransactions();
  });

  test('a failed run_events insert rolls back the seq, count, event, and queue writes', async () => {
    const harness = setup();
    const before = threadState(harness);
    harness.sqlite.exec(`
      CREATE TRIGGER fail_user_event BEFORE INSERT ON run_events
      WHEN NEW.type = 'user'
      BEGIN SELECT RAISE(ABORT, 'forced event failure'); END;
    `);

    await expect(
      enqueueThreadMessage(harness.transactions, harness.provider, ORG_ID, {
        threadId: THREAD_ID,
        text: 'rollback me',
        targetAgentIds: ['agent-1'],
        threadScoped: true,
      }),
    ).rejects.toThrow('forced event failure');

    expect(threadState(harness)).toEqual(before);
    expect(before).toEqual({ seq: 0, count: 0, events: 0, queued: 0 });
  });
});
