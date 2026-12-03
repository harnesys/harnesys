import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import type {
  CompactionOutcome,
  RunEventFeed,
  RunLifecycleStatus,
  RunRecord,
  SessionEvent,
} from 'harnesys';
import {
  enqueueCompactionRequest,
  hasPendingCompactionRequest,
} from '../org-sqlite/compaction-request.store.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { transactionStoreOf } from '../persistence/sqlite/persistence-session.fixture.ts';
import { deferred } from '../persistence/transaction/org-transaction.fixture.ts';
import type { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createCompactionChannel } from './org-runtime-compaction-channel.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';

const COMPLETED: CompactionOutcome = {
  compacted: true,
  id: 'k1',
  coveredFrom: 0,
  coveredUntil: 4,
  tokensBefore: 100,
  tokensAfter: 20,
};

interface Harness {
  kysely: ReturnType<typeof createBunSqliteKysely<OrgDB>>;
  provider: PersistenceProvider;
  transactions: OrgTransactionStore;
}

async function setup(): Promise<Harness> {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const now = new Date().toISOString();
  await kysely
    .insertInto('threads')
    .values({
      id: THREAD_ID,
      org_id: ORG_ID,
      title: 't',
      created_at: now,
      updated_at: now,
      last_read_at: now,
    })
    .execute();
  const session: OrgSession = {
    orgId: ORG_ID,
    dialect: 'sqlite',
    kysely,
    kyselyReader: kysely,
  };
  const provider = {
    dialect: 'sqlite',
    features: { addonAutomations: true },
    openOrg: async () => session,
  } as PersistenceProvider;
  const transactions = transactionStoreOf(session);
  return { kysely, provider, transactions };
}

function runRecordOf(status: RunLifecycleStatus): RunRecord {
  return {
    runId: 'run-1',
    threadId: THREAD_ID,
    status,
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function pendingFeed(): Pick<RunEventFeed, 'subscribe'> {
  return {
    subscribe: () => ({
      [Symbol.asyncIterator]: () => ({
        next: () => new Promise<IteratorResult<SessionEvent>>(() => {}),
        return: () => Promise.resolve({ done: true, value: undefined }),
      }),
    }),
  };
}

async function seedRequest(harness: Harness): Promise<void> {
  await enqueueCompactionRequest(harness.kysely, ORG_ID, {
    requestId: 'req-1',
    threadId: THREAD_ID,
    targetRunId: 'run-1',
  });
}

function channelOf(harness: Harness, status: RunLifecycleStatus | null) {
  return createCompactionChannel({
    orgId: ORG_ID,
    provider: harness.provider,
    transactions: harness.transactions,
    lifecycle: { get: () => Promise.resolve(status === null ? null : runRecordOf(status)) },
    feed: pendingFeed(),
  });
}

test('settle resolves a waiting awaitOutcome and persists the outcome', async () => {
  const harness = await setup();
  await seedRequest(harness);
  const channel = channelOf(harness, 'running');
  const waiting = channel.awaitOutcome('req-1');
  await channel.settle('req-1', COMPLETED);
  expect(await waiting).toEqual(COMPLETED);
});

test('settle waits for a held run transaction and resolves the waiter after commit', async () => {
  const harness = await setup();
  await seedRequest(harness);
  const channel = channelOf(harness, 'running');
  const waiting = channel.awaitOutcome('req-1');

  const entered = deferred();
  const release = deferred();
  const holding = harness.transactions.runInTransaction(ORG_ID, async () => {
    entered.resolve();
    await release.promise;
  });
  await entered.promise;

  let outcome: CompactionOutcome | undefined;
  void waiting.then((value) => {
    outcome = value;
  });
  let settled = false;
  const settling = channel.settle('req-1', COMPLETED).then(() => {
    settled = true;
  });
  await Bun.sleep(20);

  expect(settled).toBe(false);
  expect(outcome).toBeUndefined();

  release.resolve();
  await holding;
  await settling;
  expect(await waiting).toEqual(COMPLETED);
  const row = await harness.kysely
    .selectFrom('compaction_requests')
    .select('status')
    .where('org_id', '=', ORG_ID)
    .where('request_id', '=', 'req-1')
    .executeTakeFirstOrThrow();
  expect(row.status).toBe('settled');
});

test('a run that ends unsettled yields an error outcome', async () => {
  const harness = await setup();
  await seedRequest(harness);
  const channel = channelOf(harness, 'completed');
  expect(await channel.awaitOutcome('req-1')).toEqual({
    compacted: false,
    error: 'run ended before compaction settled',
  });
});

test('abort resolves cancelled and a pre-settled outcome is returned without waiting', async () => {
  const harness = await setup();
  await seedRequest(harness);
  const controller = new AbortController();
  const channel = channelOf(harness, 'running');
  const waiting = channel.awaitOutcome('req-1', controller.signal);
  controller.abort();
  expect(await waiting).toEqual({ compacted: false, reason: 'cancelled' });

  await channel.settle('req-1', COMPLETED);
  expect(await channel.awaitOutcome('req-1')).toEqual(COMPLETED);
});

test('a missing run record is treated as terminal and clears the pending request', async () => {
  const harness = await setup();
  await seedRequest(harness);
  const channel = channelOf(harness, null);
  expect(await channel.awaitOutcome('req-1')).toEqual({
    compacted: false,
    error: 'run ended before compaction settled',
  });
  expect(await hasPendingCompactionRequest(harness.kysely, ORG_ID, THREAD_ID)).toBe(false);
});

test('request consumes a pending request inside a real transaction without deadlocking', async () => {
  const harness = await setup();
  await seedRequest(harness);
  const channel = channelOf(harness, 'running');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const result = await Promise.race([
    channel.request(THREAD_ID, 'run-1'),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('compaction request deadlocked')), 2_000);
    }),
  ]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
  expect(result).toEqual({
    requestId: 'req-1',
    threadId: THREAD_ID,
    targetRunId: 'run-1',
  });
  expect(await hasPendingCompactionRequest(harness.kysely, ORG_ID, THREAD_ID)).toBe(false);
});
