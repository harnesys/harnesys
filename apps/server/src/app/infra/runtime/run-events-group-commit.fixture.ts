import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { SessionEvent, Snapshot } from 'harnesys';
import { ImmediateRunEventStore } from '../memory/immediate-run-events.ts';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUN_SNAPSHOTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREADS_SQL,
} from '../org-sqlite/org-sql.ts';
import * as schema from '../org-sqlite/schema/index.ts';
import type { SqliteOrgSession } from '../persistence/persistence-provider.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import {
  RecordingLogger,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { PendingCheckpointStore, pendingCheckpointOf } from './pending-checkpoint.store.ts';
import { runStoreSessionOf } from './run-append-context.ts';
import { type RunEventStoreOptions, SqliteRunEventStore } from './sqlite-run-events.adapter.ts';

export const ORG_ID = 'org-1';
export const OTHER_ORG_ID = 'org-2';
export const THREAD_ID = 'thread-1';
export const RUN_ID = 'run-1';
export const OTHER_THREAD_ID = 'thread-2';
export const OTHER_RUN_ID = 'run-2';
const AT = '2026-11-05T00:00:00.000Z';

export interface Harness {
  store: SqliteRunEventStore;
  immediate: ImmediateRunEventStore;
  transactions: OrgTransactionStore;
  checkpoints: PendingCheckpointStore;
  sqlite: Database;
}

export interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

export interface EventRow {
  seq: number;
  type: string;
  text: string | null;
}

const openHarnesses: Harness[] = [];

export function harnessOf(options?: RunEventStoreOptions): Harness {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_THREADS_SQL);
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite.exec(CREATE_RUN_EVENTS_SQL);
  sqlite.exec(CREATE_RUN_SNAPSHOTS_SQL);
  insertThread(sqlite, THREAD_ID);
  insertThread(sqlite, OTHER_THREAD_ID);
  insertRun(sqlite, RUN_ID, THREAD_ID);
  insertRun(sqlite, OTHER_RUN_ID, OTHER_THREAD_ID);
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  const session: SqliteOrgSession = {
    orgId: ORG_ID,
    dialect: 'sqlite',
    db: drizzle(sqlite, { schema }),
    sqlite,
    kysely,
    kyselyReader: kysely,
  };
  const transactions = new OrgTransactionStore(
    sessionProvider(
      new Map([
        [ORG_ID, session],
        [OTHER_ORG_ID, session],
      ]),
    ),
    new RecordingLogger(),
  );
  const checkpoints = new PendingCheckpointStore(ORG_ID);
  const deps = {
    session: runStoreSessionOf(session),
    orgId: ORG_ID,
    transactions,
    checkpoints,
    ...options,
  };
  const harness: Harness = {
    store: new SqliteRunEventStore(deps),
    immediate: new ImmediateRunEventStore(deps),
    transactions,
    checkpoints,
    sqlite,
  };
  openHarnesses.push(harness);
  return harness;
}

export async function closeHarnesses(): Promise<void> {
  for (const harness of openHarnesses.splice(0)) {
    await harness.store.close();
    await harness.immediate.close();
    harness.sqlite.close();
  }
}

export function deferred(): Deferred {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

export async function captureThrown(work: () => unknown): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  return undefined;
}

export function withinDeadline<T>(work: Promise<T>): Promise<T> {
  return Promise.race([
    work,
    Bun.sleep(1_000).then(() => {
      throw new Error('append did not resolve while the transaction was open');
    }),
  ]);
}

function insertThread(sqlite: Database, threadId: string): void {
  sqlite
    .prepare(
      `INSERT INTO threads (id, org_id, title, created_at, updated_at)
       VALUES (?, 'org-1', 'thread', ?, ?)`,
    )
    .run(threadId, AT, AT);
}

function insertRun(sqlite: Database, runId: string, threadId: string): void {
  sqlite
    .prepare(
      `INSERT INTO runs (run_id, org_id, thread_id, agent_id, agent_name, status, created_at, updated_at)
       VALUES (?, 'org-1', ?, 'agent-1', 'Coder', 'running', ?, ?)`,
    )
    .run(runId, threadId, AT, AT);
}

export function userEvent(text: string, clientEventId?: string): SessionEvent {
  return { type: 'user', text, ...(clientEventId === undefined ? {} : { clientEventId }) };
}

export function seqEvent(text: string, seq: number): SessionEvent {
  return { type: 'user', text, seq };
}

export function memoryEvent(): SessionEvent {
  return { type: 'memory', subtype: 'memory.consolidated' };
}

export function stepEvent(engSeq: number, seq?: number): SessionEvent {
  return { type: 'user', text: 'step', engSeq, ...(seq === undefined ? {} : { seq }) };
}

export function snapshotOf(runId: string, sessionId: string, engSeq: number): Snapshot {
  return {
    sessionId,
    runId,
    definitionHash: 'h',
    planHash: 'p',
    sequence: engSeq,
    status: 'running',
    runtimeVersion: '0.3.0',
    initialInput: null,
    state: { messages: [] },
    cursor: { nodes: {} },
  };
}

export function snapshotCount(sqlite: Database, runId: string): number {
  const row = sqlite
    .prepare('SELECT COUNT(*) AS count FROM run_snapshots WHERE run_id = ?')
    .get(runId) as { count: number };
  return row.count;
}

export function registerCheckpoint(
  checkpoints: PendingCheckpointStore,
  runId: string,
  sessionId: string,
  engSeq: number,
): void {
  checkpoints.register(pendingCheckpointOf(sessionId, snapshotOf(runId, sessionId, engSeq), []));
}

export function eventRows(sqlite: Database): EventRow[] {
  const rows = sqlite
    .prepare('SELECT seq, type, metadata FROM run_events ORDER BY seq')
    .all() as Array<{ seq: number; type: string; metadata: string | null }>;
  return rows.map((row) => {
    const metadata: { text?: unknown } = row.metadata === null ? {} : JSON.parse(row.metadata);
    return {
      seq: row.seq,
      type: row.type,
      text: typeof metadata.text === 'string' ? metadata.text : null,
    };
  });
}

export function eventCount(sqlite: Database): number {
  const row = sqlite.prepare('SELECT COUNT(*) AS n FROM run_events').get();
  return row === null || typeof row !== 'object' || !('n' in row) ? 0 : Number(row.n);
}

export function lastSeqOf(sqlite: Database, runId: string): number {
  const row = sqlite.prepare('SELECT last_seq FROM runs WHERE run_id = ?').get(runId);
  return row === null || typeof row !== 'object' || !('last_seq' in row) ? 0 : Number(row.last_seq);
}
