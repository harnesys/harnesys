import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import type { CompactionOutcome } from 'harnesys';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  enqueueCompactionRequest,
  hasPendingCompactionRequest,
  readCompactionOutcome,
  settleCompactionRequest,
  takePendingCompactionRequest,
  withdrawCompactionRequest,
} from './compaction-request.store.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';

async function setup(): Promise<ReturnType<typeof createBunSqliteKysely<OrgDB>>> {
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
  return kysely;
}

const COMPLETED: CompactionOutcome = {
  compacted: true,
  id: 'k1',
  coveredFrom: 0,
  coveredUntil: 4,
  tokensBefore: 100,
  tokensAfter: 20,
};

test('take is run-scoped and one-shot', async () => {
  const db = await setup();
  await enqueueCompactionRequest(db, ORG_ID, {
    requestId: 'req-1',
    threadId: THREAD_ID,
    targetRunId: 'run-1',
  });
  expect(await hasPendingCompactionRequest(db, ORG_ID, THREAD_ID)).toBe(true);
  expect(await takePendingCompactionRequest(db, ORG_ID, THREAD_ID, 'run-other')).toBeNull();
  expect(await takePendingCompactionRequest(db, ORG_ID, THREAD_ID, 'run-1')).toEqual({
    requestId: 'req-1',
    threadId: THREAD_ID,
    targetRunId: 'run-1',
  });
  expect(await takePendingCompactionRequest(db, ORG_ID, THREAD_ID, 'run-1')).toBeNull();
  expect(await hasPendingCompactionRequest(db, ORG_ID, THREAD_ID)).toBe(false);
});

test('settle persists the outcome once and readOutcome returns it', async () => {
  const db = await setup();
  await enqueueCompactionRequest(db, ORG_ID, {
    requestId: 'req-1',
    threadId: THREAD_ID,
    targetRunId: 'run-1',
  });
  await takePendingCompactionRequest(db, ORG_ID, THREAD_ID, 'run-1');
  await settleCompactionRequest(db, ORG_ID, 'req-1', COMPLETED);
  await settleCompactionRequest(db, ORG_ID, 'req-1', {
    compacted: false,
    reason: 'empty-history',
  });
  expect(await readCompactionOutcome(db, ORG_ID, 'req-1')).toEqual(COMPLETED);
});

test('withdraw removes a pending request and blocks late settle', async () => {
  const db = await setup();
  await enqueueCompactionRequest(db, ORG_ID, {
    requestId: 'req-1',
    threadId: THREAD_ID,
    targetRunId: 'run-1',
  });
  await withdrawCompactionRequest(db, ORG_ID, 'req-1');
  expect(await takePendingCompactionRequest(db, ORG_ID, THREAD_ID, 'run-1')).toBeNull();
  expect(await hasPendingCompactionRequest(db, ORG_ID, THREAD_ID)).toBe(false);
  await settleCompactionRequest(db, ORG_ID, 'req-1', COMPLETED);
  expect(await readCompactionOutcome(db, ORG_ID, 'req-1')).toBeNull();
});

test('enqueue is idempotent per requestId and withdraw never touches a consumed request', async () => {
  const db = await setup();
  const request = { requestId: 'req-1', threadId: THREAD_ID, targetRunId: 'run-1' };
  await enqueueCompactionRequest(db, ORG_ID, request);
  await enqueueCompactionRequest(db, ORG_ID, request);
  await takePendingCompactionRequest(db, ORG_ID, THREAD_ID, 'run-1');
  await withdrawCompactionRequest(db, ORG_ID, 'req-1');
  await settleCompactionRequest(db, ORG_ID, 'req-1', COMPLETED);
  expect(await readCompactionOutcome(db, ORG_ID, 'req-1')).toEqual(COMPLETED);
});

test('a pending request whose target run is terminal does not block the thread', async () => {
  const db = await setup();
  const now = new Date().toISOString();
  await db
    .insertInto('runs')
    .values({
      run_id: 'run-1',
      org_id: ORG_ID,
      thread_id: THREAD_ID,
      agent_name: 'a',
      status: 'completed',
      attempt: 1,
      lease_epoch: 1,
      last_seq: 0,
      created_at: now,
      updated_at: now,
    })
    .execute();
  await enqueueCompactionRequest(db, ORG_ID, {
    requestId: 'req-1',
    threadId: THREAD_ID,
    targetRunId: 'run-1',
  });
  expect(await hasPendingCompactionRequest(db, ORG_ID, THREAD_ID)).toBe(false);
});
