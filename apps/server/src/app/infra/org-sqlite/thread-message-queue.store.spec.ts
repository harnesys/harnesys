import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { RunAcceptedResponse } from '@harnesys/contracts';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { RunRecord } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import type { OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  RecordingLogger,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createSteeringChannel, drainThreadMessageQueue } from '../runtime/org-runtime-queue.ts';
import type { SendThreadMessageInput } from '../runtime/org-runtime-runs.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';
import type { OrgSqliteDb } from './org-sqlite-session.ts';
import * as schema from './schema/index.ts';
import { threadsTable } from './schema/index.ts';
import {
  deleteQueuedThreadMessage,
  enqueueThreadMessage,
  listQueuedThreadMessages,
  listUndeliveredQueueThreadIds,
  markThreadMessageDelivered,
} from './thread-message-queue.store.ts';

interface TestHarness {
  sqlite: Database;
  db: OrgSqliteDb;
  provider: PersistenceProvider;
  transactions: OrgTransactionStore;
  sends: SendThreadMessageInput[];
  busy: boolean;
  needsInput: boolean;
  drain: (threadId: string) => ReturnType<typeof drainThreadMessageQueue>;
}

function setup(orgIds: readonly string[] = ['org-1']): TestHarness {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  const db = drizzle(sqlite, { schema });
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const sessions = new Map<string, OrgSession>(
    orgIds.map((orgId) => [
      orgId,
      { orgId, dialect: 'sqlite', db, sqlite, kysely, kyselyReader: kysely },
    ]),
  );
  const provider = sessionProvider(sessions);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  const firstOrg = orgIds[0];
  if (firstOrg !== undefined) {
    insertThread(db, 'thread-1', firstOrg);
  }
  const harness: TestHarness = {
    sqlite,
    db,
    provider,
    transactions,
    sends: [],
    busy: false,
    needsInput: false,
    drain: () => {
      throw new Error('not wired');
    },
  };
  const lifecycle = {
    get: (): Promise<RunRecord | null> => Promise.resolve(null),
    activeByThread: (threadId: string): Promise<RunRecord | null> =>
      Promise.resolve(
        harness.busy
          ? {
              runId: 'run-active',
              threadId,
              status: harness.needsInput ? 'needs_input' : 'running',
              attempt: 1,
              leaseEpoch: 1,
              lastSeq: 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
          : null,
      ),
  };
  const send = (input: SendThreadMessageInput): Promise<RunAcceptedResponse> => {
    if (harness.busy) {
      throw Object.assign(new Error('thread busy'), { code: 'thread_busy' });
    }
    harness.sends.push(input);
    return Promise.resolve({
      runId: `run-${harness.sends.length}`,
      threadId: input.threadId,
      status: 'queued',
    });
  };
  harness.drain = (threadId) =>
    drainThreadMessageQueue(
      {
        persistence: provider,
        orgId: 'org-1',
        lifecycle,
        send,
        onDelivered: () => {},
      },
      threadId,
    );
  return harness;
}

function insertThread(db: OrgSqliteDb, threadId: string, orgId: string): void {
  db.insert(threadsTable)
    .values({
      id: threadId,
      orgId,
      title: 't',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    .run();
}

async function enqueue(
  harness: TestHarness,
  text: string,
  options: { orgId?: string; threadId?: string; offsetMs?: number } = {},
): Promise<string> {
  const orgId = options.orgId ?? 'org-1';
  const threadId = options.threadId ?? 'thread-1';
  const result = await enqueueThreadMessage(harness.transactions, harness.provider, orgId, {
    threadId,
    text,
    targetAgentIds: ['agent-1'],
  });
  const id = result.itemIds[0] ?? '';
  if (options.offsetMs !== undefined && options.offsetMs > 0 && id !== '') {
    harness.sqlite
      .query('UPDATE thread_message_queue SET queued_at = ? WHERE item_id = ?')
      .run(new Date(Date.now() + options.offsetMs).toISOString(), id);
  }
  return id;
}

function queueRowCount(harness: TestHarness): number {
  const row = harness.sqlite.query('SELECT COUNT(*) AS count FROM thread_message_queue').get() as {
    count: number;
  };
  return row.count;
}

describe('thread message queue', () => {
  afterEach(() => {
    unbindOrgTransactions();
  });

  test('drain delivers head as a run when idle and clears the queue', async () => {
    const h = setup();
    await enqueue(h, 'hello');
    const result = await h.drain('thread-1');
    expect(result).toEqual({ status: 'delivered', runId: 'run-1' });
    expect(h.sends).toHaveLength(1);
    expect(h.sends[0]?.text).toBe('hello');
    expect(h.sends[0]?.agentId).toBe('agent-1');
    const items = await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1');
    expect(items).toHaveLength(0);
    expect(await h.drain('thread-1')).toEqual({ status: 'empty' });
  });

  test('drain keeps the item queued with delivered_at unset while busy', async () => {
    const h = setup();
    h.busy = true;
    await enqueue(h, 'hello');
    const result = await h.drain('thread-1');
    expect(result).toEqual({ status: 'busy' });
    expect(h.sends).toHaveLength(0);
    const items = await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1');
    expect(items).toHaveLength(1);
    expect(items[0]?.deliveredAt).toBeNull();
  });

  test('drain delivers items in FIFO order of queued_at', async () => {
    const h = setup();
    await enqueue(h, 'first');
    await enqueue(h, 'second', { offsetMs: 50 });
    const result = await h.drain('thread-1');
    expect(result.status).toBe('delivered');
    expect(h.sends.map((s) => s.text)).toEqual(['first']);
    await h.drain('thread-1');
    expect(h.sends.map((s) => s.text)).toEqual(['first', 'second']);
  });

  test('delete removes undelivered item; duplicate clientEventId is idempotent', async () => {
    const h = setup();
    const first = await enqueueThreadMessage(h.transactions, h.provider, 'org-1', {
      threadId: 'thread-1',
      text: 'one',
      clientEventId: 'ce-1',
    });
    expect(first.itemIds).toHaveLength(1);
    const dup = await enqueueThreadMessage(h.transactions, h.provider, 'org-1', {
      threadId: 'thread-1',
      text: 'one',
      clientEventId: 'ce-1',
    });
    expect(dup.itemIds).toHaveLength(0);
    expect(await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1')).toHaveLength(1);
    const itemId =
      (await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1'))[0]?.itemId ?? '';
    expect(await deleteQueuedThreadMessage(h.provider, 'org-1', 'thread-1', itemId)).toHaveLength(
      1,
    );
    expect(await deleteQueuedThreadMessage(h.provider, 'org-1', 'thread-1', itemId)).toHaveLength(
      0,
    );
    expect(await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1')).toHaveLength(0);
  });

  test('steer returns undelivered items FIFO; ack marks them delivered', async () => {
    const h = setup();
    await enqueue(h, 'first');
    await enqueue(h, 'second', { offsetMs: 50 });
    await enqueue(h, 'delivered-already');
    const deliveredItem = (await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1')).find(
      (i) => i.text === 'delivered-already',
    );
    await markThreadMessageDelivered(
      h.provider,
      'org-1',
      deliveredItem?.itemId ?? '',
      new Date().toISOString(),
    );
    const channel = createSteeringChannel(h.provider, 'org-1');
    const steered = await channel.steer('thread-1');
    expect(steered.map((m) => m.text)).toEqual(['first', 'second']);
    await channel.ack(steered.map((m) => m.itemId ?? ''));
    const items = await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1');
    expect(items).toHaveLength(0);
  });

  test('a queue row without a client event id keeps one identity across steering and wake', async () => {
    const h = setup();
    const itemId = await enqueue(h, 'same message');
    const channel = createSteeringChannel(h.provider, 'org-1');
    const steered = await channel.steer('thread-1');
    const wake = await h.drain('thread-1');

    expect(wake.status).toBe('delivered');
    expect(steered[0]?.clientEventId).toBe(`queue:${itemId}`);
    expect(h.sends[0]?.clientEventId).toBe(`queue:${itemId}`);
  });

  test('steer with empty queue returns [] and marks nothing', async () => {
    const h = setup();
    const channel = createSteeringChannel(h.provider, 'org-1');
    expect(await channel.steer('thread-1')).toEqual([]);
    await enqueue(h, 'later');
    expect(await channel.steer('thread-2')).toEqual([]);
    expect(
      (await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1'))[0]?.deliveredAt,
    ).toBeNull();
  });

  test('run-targeted messages reach only their run', async () => {
    const h = setup();
    const thread = await enqueueThreadMessage(h.transactions, h.provider, 'org-1', {
      threadId: 'thread-1',
      text: 'user hello',
    });
    expect(thread.itemIds.length).toBeGreaterThan(0);
    const runScoped = await enqueueThreadMessage(h.transactions, h.provider, 'org-1', {
      threadId: 'thread-1',
      text: 'nudge for child',
      targetRunId: 'child-run-1',
      origin: 'agent',
    });
    expect(runScoped.itemIds.length).toBeGreaterThan(0);
    await enqueueThreadMessage(h.transactions, h.provider, 'org-1', {
      threadId: 'thread-1',
      text: '[background agent X finished] report',
      origin: 'agent',
    });
    const channel = createSteeringChannel(h.provider, 'org-1');
    const rootItems = await channel.steer('thread-1');
    expect(rootItems.map((m) => m.text)).toEqual([
      'user hello',
      '[background agent X finished] report',
    ]);
    const childItems = await channel.steerRun('thread-1', 'child-run-1');
    expect(childItems.map((m) => m.text)).toEqual(['nudge for child']);
    const otherChild = await channel.steerRun('thread-1', 'child-run-2');
    expect(otherChild).toEqual([]);
  });

  test('drain reports pending_ask reason when the active run needs input', async () => {
    const h = setup();
    h.busy = true;
    h.needsInput = true;
    await enqueue(h, 'hello');
    const result = await h.drain('thread-1');
    expect(result).toEqual({ status: 'busy', reason: 'pending_ask' });
  });

  test('another org cannot see, acknowledge, or delete the queued message', async () => {
    const h = setup(['org-a', 'org-b']);
    insertThread(h.db, 'thread-b', 'org-b');
    await enqueue(h, 'for org a', { orgId: 'org-a' });
    await enqueue(h, 'for org b', { orgId: 'org-b', threadId: 'thread-b' });

    const orgA = await listQueuedThreadMessages(h.provider, 'org-a', 'thread-1');
    const orgB = await listQueuedThreadMessages(h.provider, 'org-b', 'thread-b');
    expect(orgA.map((item) => item.text)).toEqual(['for org a']);
    expect(orgB.map((item) => item.text)).toEqual(['for org b']);
    expect(await listQueuedThreadMessages(h.provider, 'org-b', 'thread-1')).toEqual([]);
    expect(await listUndeliveredQueueThreadIds(h.provider, 'org-a')).toEqual(['thread-1']);

    const itemId = orgA[0]?.itemId ?? '';
    expect(await deleteQueuedThreadMessage(h.provider, 'org-b', 'thread-1', itemId)).toHaveLength(
      0,
    );
    expect(await listQueuedThreadMessages(h.provider, 'org-a', 'thread-1')).toHaveLength(1);
  });

  test('deleting the thread cascades queued rows', async () => {
    const h = setup();
    await enqueue(h, 'cascade me');
    h.sqlite.exec('PRAGMA foreign_keys = ON;');
    expect(queueRowCount(h)).toBe(1);

    h.db.delete(threadsTable).run();

    expect(queueRowCount(h)).toBe(0);
    expect(await listQueuedThreadMessages(h.provider, 'org-1', 'thread-1')).toEqual([]);
  });
});
