import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  RecordingLogger,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { queueOpsOf } from './org-runtime-queue-ops.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';

function setup() {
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
  return { provider, transactions };
}

describe('queueOps thread event publication', () => {
  afterEach(() => {
    unbindOrgTransactions();
  });

  test('an enqueued thread-scoped message is published with its reserved threadSeq', async () => {
    const { provider, transactions } = setup();
    const published: { threadId: string; event: SessionEvent }[] = [];
    const ops = queueOpsOf(
      { transactions, persistence: provider, orgId: ORG_ID },
      async () => ({ status: 'empty' }),
      () => {},
      (threadId, event) => {
        published.push({ threadId, event });
      },
    );
    const result = await ops.enqueueMessage({
      threadId: THREAD_ID,
      threadScoped: true,
      text: '<event kind="approval" source="agent_change">x</event>',
      clientEventId: 'agent-change-decision:1',
      targetAgentIds: ['agent-1'],
    });
    expect(published).toHaveLength(1);
    expect(published[0]?.threadId).toBe(THREAD_ID);
    expect(published[0]?.event).toMatchObject({
      type: 'user',
      threadSeq: result.threadSeq,
      clientEventId: 'agent-change-decision:1',
      text: '<event kind="approval" source="agent_change">x</event>',
    });
  });

  test('a queue-only message stays off the thread', async () => {
    const { provider, transactions } = setup();
    const published: SessionEvent[] = [];
    const ops = queueOpsOf(
      { transactions, persistence: provider, orgId: ORG_ID },
      async () => ({ status: 'empty' }),
      () => {},
      (_threadId, event) => {
        published.push(event);
      },
    );
    const result = await ops.enqueueMessage({
      threadId: THREAD_ID,
      text: 'queued for later',
      clientEventId: 'queued-1',
      targetAgentIds: ['agent-1'],
    });
    expect(result.threadSeq).toBeNull();
    expect(published).toHaveLength(0);
  });
});
