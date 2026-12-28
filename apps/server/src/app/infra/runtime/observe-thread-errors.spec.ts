import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { observeThreadErrors } from './observe-thread-errors.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';

type OrgExecutor = ReturnType<typeof createBunSqliteKysely<OrgDB>>;

class MemoryOrgProvider extends PersistenceProvider {
  readonly dialect = 'sqlite' as const;

  constructor(private readonly session: OrgSession) {
    super();
  }

  override openOrg(): Promise<OrgSession> {
    return Promise.resolve(this.session);
  }
}

function sessionOf(db: OrgExecutor) {
  return { kysely: db, kyselyReader: db };
}

function bindTransactions(db: OrgExecutor): void {
  bindOrgTransactions(
    new OrgTransactionStore(
      new MemoryOrgProvider({ orgId: ORG_ID, dialect: 'sqlite', kysely: db, kyselyReader: db }),
      new RecordingLogger(),
    ),
  );
}

async function setup(): Promise<OrgExecutor> {
  const sqlite = new Database(':memory:');
  ensureOrgSchema((sql) => sqlite.exec(sql));
  const db = createBunSqliteKysely<OrgDB>(sqlite);
  const now = new Date().toISOString();
  await db
    .insertInto('threads')
    .values({
      id: THREAD_ID,
      org_id: ORG_ID,
      title: 't',
      created_at: now,
      updated_at: now,
    })
    .execute();
  return db;
}

async function insertRun(
  db: OrgExecutor,
  runId: string,
  parentRunId: string | null,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .insertInto('runs')
    .values({
      run_id: runId,
      org_id: ORG_ID,
      thread_id: THREAD_ID,
      agent_name: 'a',
      status: 'running',
      parent_run_id: parentRunId,
      created_at: now,
      updated_at: now,
    })
    .execute();
}

describe('observeThreadErrors', () => {
  afterEach(() => {
    unbindOrgTransactions();
  });

  test('surfaces every recognized event in a batch, not only the first', async () => {
    const db = await setup();
    bindTransactions(db);
    const events = [
      { type: 'run.failed', runId: 'run-1', seq: 1, message: 'boom' },
      { type: 'done', runId: 'run-1', seq: 2 },
    ] as SessionEvent[];
    const observed = await observeThreadErrors(sessionOf(db), ORG_ID, THREAD_ID, 'run-1', events);
    expect(observed.map((event) => event.type)).toEqual(['failed', 'finished']);
  });

  test('records lastError for a failed run', async () => {
    const db = await setup();
    bindTransactions(db);
    await observeThreadErrors(sessionOf(db), ORG_ID, THREAD_ID, 'run-1', [
      { type: 'run.failed', runId: 'run-1', seq: 1, message: 'boom' },
    ] as SessionEvent[]);
    const row = await db.selectFrom('threads').selectAll().executeTakeFirstOrThrow();
    expect(row.metadata).toContain('"message":"boom"');
  });

  test('ignores child runs: their failure is not a thread failure', async () => {
    const db = await setup();
    await insertRun(db, 'run-root', null);
    await insertRun(db, 'run-child', 'run-root');
    const observed = await observeThreadErrors(sessionOf(db), ORG_ID, THREAD_ID, 'run-child', [
      { type: 'run.failed', runId: 'run-child', seq: 1, message: 'delegated_ask' },
      { type: 'done', runId: 'run-child', seq: 2 },
    ] as SessionEvent[]);
    expect(observed).toEqual([]);
    const row = await db.selectFrom('threads').selectAll().executeTakeFirstOrThrow();
    expect(row.metadata ?? '').not.toContain('delegated_ask');
  });

  test('executes zero DB queries when batch has no observed event types', async () => {
    let queryCount = 0;
    const countingKysely = {
      selectFrom: () => {
        queryCount += 1;
        throw new Error('unexpected DB query');
      },
    } as never;
    const session = { kysely: countingKysely, kyselyReader: countingKysely };
    const events = [
      { type: 'user', runId: 'run-1', seq: 1 },
      { type: 'tool', runId: 'run-1', seq: 2 },
      { type: 'context', runId: 'run-1', seq: 3 },
    ] as SessionEvent[];

    const observed = await observeThreadErrors(session, ORG_ID, THREAD_ID, 'run-1', events);
    expect(observed).toEqual([]);
    expect(queryCount).toBe(0);
    expect(await observeThreadErrors(session, ORG_ID, THREAD_ID, 'run-1', [])).toEqual([]);
    expect(queryCount).toBe(0);
  });
});
