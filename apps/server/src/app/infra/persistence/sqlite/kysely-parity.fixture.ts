import { Database } from 'bun:sqlite';
import { spyOn } from 'bun:test';
import { and, eq, gt, isNull, lt, lte, type SQL, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { RunRecord } from 'harnesys';
import type { InsertObject, Kysely } from 'kysely';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREADS_SQL,
} from '../../org-sqlite/org-sql.ts';
import { CREATE_EVENT_CLAIMS_SQL } from '../../org-sqlite/org-sql-fleet.ts';
import type { OrgSqliteDb, OrgSqliteHandle } from '../../org-sqlite/org-sqlite-session.ts';
import * as schema from '../../org-sqlite/schema/index.ts';
import {
  DEFAULT_STALE_RUN_GRACE_MS,
  SqliteRunLifecycleStore,
} from '../../runtime/sqlite-run-lifecycle.adapter.ts';
import { rowToRecord } from '../../runtime/sqlite-run-records.ts';
import { notWorkerClaimedRun } from '../../runtime/worker-claims.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { createBunSqliteKysely } from './bun-sqlite-dialect.ts';
import { sessionOfOrg, transactionStoreOf } from './persistence-session.fixture.ts';

export const NOW = '2026-11-05T00:00:00.000Z';
export const ORG_ID = 'org-parity';
export const TIMESTAMP = 1762300800000;

const T = TIMESTAMP;
const S = Date.parse(NOW) + 3_600_000;
const G = DEFAULT_STALE_RUN_GRACE_MS;
const runs = schema.runsTable;
const INSERT_CLAIM_SQL =
  'INSERT INTO event_claims (run_id, node_id, lease_until, token, done_at) VALUES (?, ?, ?, ?, ?)';
const ENSURE_THREAD_SQL = `INSERT OR IGNORE INTO threads (id, org_id, title, created_at, updated_at, last_read_at) VALUES (?, ?, ?, ?, ?, ?)`;

export const RUN_COLUMNS =
  'run_id thread_id agent_id agent_name status interrupt_id wait_fire_at wake_key parent_run_id attempt lease_instance_id lease_expires_at lease_epoch last_seq started_by_user_id via on_node_id environment purpose created_at updated_at'.split(
    ' ',
  );

export const RUN_EVENT_COLUMNS =
  'thread_id thread_seq run_id seq type timestamp metadata client_event_id conversational'.split(
    ' ',
  );

export const THREAD_COLUMNS =
  'id org_id title kind auto_reply_agent_id policy last_thread_seq conversation_count parent_thread_id fork_at inherited_event_count metadata issue_id run_profile_id run_directory workspace_ref created_at updated_at last_read_at'.split(
    ' ',
  );

export interface Fixture {
  sqlite: Database;
  db: OrgSqliteDb;
  kysely: Kysely<OrgDB>;
  handle: OrgSqliteHandle;
}

export interface StatementRecorder {
  statements: string[];
  restore: () => void;
}

export function openFixture(): Fixture {
  const sqlite = new Database(':memory:');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  sqlite.exec(CREATE_THREADS_SQL);
  sqlite.exec(CREATE_RUNS_SQL);
  sqlite.exec(CREATE_RUN_EVENTS_SQL);
  sqlite.exec(CREATE_EVENT_CLAIMS_SQL);
  const db = drizzle(sqlite, { schema });
  const kysely = createBunSqliteKysely<OrgDB>(sqlite);
  return {
    sqlite,
    db,
    kysely,
    handle: { sqlite, db, kysely, reader: sqlite, kyselyReader: kysely },
  };
}

export function recordStatements(sqlite: Database): StatementRecorder {
  const statements: string[] = [];
  const original = sqlite.prepare.bind(sqlite);
  const spy = spyOn(sqlite, 'prepare').mockImplementation((sql: string) => {
    statements.push(sql);
    return original(sql);
  });
  return { statements, restore: () => spy.mockRestore() };
}

export function journalMode(fixture: Fixture): string {
  const row = fixture.sqlite.query('PRAGMA journal_mode').get();
  if (row === null) {
    throw new Error('PRAGMA journal_mode returned no row');
  }
  return (row as { journal_mode: string }).journal_mode;
}

export function threadValues(id: string): InsertObject<OrgDB, 'threads'> {
  return {
    id,
    org_id: ORG_ID,
    title: `Thread ${id}`,
    created_at: NOW,
    updated_at: NOW,
    last_read_at: NOW,
  };
}

export function runValues(runId: string, threadId: string): InsertObject<OrgDB, 'runs'> {
  return {
    run_id: runId,
    thread_id: threadId,
    agent_name: 'coder',
    status: 'queued',
    created_at: NOW,
    updated_at: NOW,
  };
}

export function eventValues(
  threadId: string,
  threadSeq: number,
): InsertObject<OrgDB, 'run_events'> {
  return {
    thread_id: threadId,
    thread_seq: threadSeq,
    type: 'agent.started',
    timestamp: TIMESTAMP,
    metadata: JSON.stringify({ agentName: 'coder' }),
  };
}

export function insertThreadWithDrizzle(fixture: Fixture, id: string): void {
  fixture.db
    .insert(schema.threadsTable)
    .values({
      id,
      orgId: ORG_ID,
      title: `Thread ${id}`,
      createdAt: NOW,
      updatedAt: NOW,
      lastReadAt: NOW,
    })
    .run();
}

export function insertRunWithDrizzle(fixture: Fixture, runId: string, threadId: string): void {
  fixture.db
    .insert(runs)
    .values({
      runId,
      threadId,
      agentName: 'coder',
      status: 'running',
      createdAt: NOW,
      updatedAt: NOW,
    })
    .run();
}

export function insertRunEventWithDrizzle(
  fixture: Fixture,
  threadSeq: number,
  conversational: number,
): void {
  fixture.db
    .insert(schema.runEventsTable)
    .values({
      threadId: 'thread-1',
      threadSeq,
      runId: 'run-1',
      seq: threadSeq,
      type: 'agent.started',
      timestamp: TIMESTAMP,
      metadata: JSON.stringify({ agentName: 'coder' }),
      clientEventId: `client-${threadSeq}`,
      conversational,
    })
    .run();
}

interface RunSeed {
  runId: string;
  threadId: string;
  status: string;
  agentId?: string | null;
  interruptId?: string | null;
  waitFireAt?: number | null;
  wakeKey?: string | null;
  parentRunId?: string | null;
  attempt?: number;
  leaseInstanceId?: string | null;
  leaseExpiresAt?: number | null;
  leaseEpoch?: number;
  lastSeq?: number;
  startedByUserId?: string | null;
  via?: string;
  onNodeId?: string | null;
  environment?: string | null;
  purpose?: string | null;
  createdAt?: string;
  updatedAt?: string;
  claim?: string | null;
}

const at = (seconds: number): string => new Date(Date.parse(NOW) + seconds * 1000).toISOString();

function insertRunRowWithDrizzle(fixture: Fixture, seed: RunSeed): void {
  const { claim, ...row } = seed;
  fixture.sqlite.query(ENSURE_THREAD_SQL).run(row.threadId, ORG_ID, row.threadId, NOW, NOW, NOW);
  fixture.db
    .insert(runs)
    .values({
      ...row,
      agentName: 'coder',
      createdAt: row.createdAt ?? NOW,
      updatedAt: row.updatedAt ?? NOW,
    })
    .run();
  if (claim !== undefined) {
    const token = `token-${row.runId}`;
    fixture.sqlite.query(INSERT_CLAIM_SQL).run(row.runId, 'node-1', NOW, token, claim);
  }
}

export function runLifecycleOf(fixture: Fixture): SqliteRunLifecycleStore {
  return new SqliteRunLifecycleStore({
    session: fixture.handle,
    orgId: ORG_ID,
    transactions: transactionStoreOf(sessionOfOrg(fixture.handle, ORG_ID)),
    appendWithinTx: () => [],
  });
}

export function seedLifecycleRows(fixture: Fixture): void {
  const row = (runId: string, threadId: string, status: string, fields = {}): void =>
    insertRunRowWithDrizzle(fixture, { runId, threadId, status, ...fields });

  row('r-parent', 't-parent', 'completed', { createdAt: at(0) });
  row('r-read', 't-read', 'running', {
    agentId: 'agent-1',
    interruptId: 'int-1',
    waitFireAt: T + 5,
    wakeKey: 'wake-read',
    leaseInstanceId: 'lease-1',
    leaseExpiresAt: T + 9,
    leaseEpoch: 2,
    lastSeq: 3,
    attempt: 4,
    startedByUserId: 'user-1',
    via: 'agent',
    onNodeId: 'node-1',
    environment: '{"k":1}',
    purpose: 'compact',
    createdAt: at(7),
    updatedAt: at(8),
  });
  row('r-read-done', 't-read', 'completed', { createdAt: at(9) });
  row('r-child-late', 't-read', 'completed', { parentRunId: 'r-read', createdAt: at(4) });
  row('r-child-early', 't-read', 'completed', { parentRunId: 'r-read', createdAt: at(2) });
  row('r-cl1', 't-cl1', 'queued', { createdAt: at(2) });
  row('r-cl2', 't-cl2', 'queued', { createdAt: at(3) });
  row('r-cl3', 't-cl3', 'queued', { createdAt: at(4) });
  row('r-cl-child', 't-cl3', 'queued', { parentRunId: 'r-parent', createdAt: at(1) });
  row('r-cl-claimed', 't-cl5', 'queued', { createdAt: at(5), claim: null });
  row('r-cl-done', 't-cl6', 'queued', { createdAt: at(6), claim: at(7) });
  row('r-wait-1', 't-w1', 'waiting', { waitFireAt: T + 2000, wakeKey: 'k1', updatedAt: at(2) });
  row('r-wait-2', 't-w2', 'waiting', { waitFireAt: T + 1000, wakeKey: 'k2', updatedAt: at(1) });
  row('r-wait-3', 't-w3', 'waiting', { wakeKey: 'k3', updatedAt: at(3) });
  row('r-wait-4', 't-w4', 'waiting', { waitFireAt: T + 500, updatedAt: at(4) });
  row('r-wait-future', 't-w5', 'waiting', { waitFireAt: T + 20_000, updatedAt: at(5) });
  row('r-stale-null', 't-s1', 'running', { updatedAt: at(1) });
  row('r-stale-exp', 't-s2', 'running', { leaseExpiresAt: S - 100_000, updatedAt: at(2) });
  row('r-stale-live', 't-s3', 'running', { leaseExpiresAt: S + 100_000, updatedAt: at(1) });
  row('r-stale-recent', 't-s4', 'running', { updatedAt: new Date(S - 1000).toISOString() });
  row('r-stale-child', 't-s4', 'running', { parentRunId: 'r-parent', updatedAt: at(1) });
  row('r-lease-edge', 't-s9', 'running', { leaseExpiresAt: S - G, updatedAt: at(1) });
  row('r-updated-edge', 't-s10', 'running', { updatedAt: new Date(S - G).toISOString() });
  row('r-stale-claimed', 't-s6', 'running', { updatedAt: at(1), claim: null });
  row('r-stale-done', 't-s7', 'running', { updatedAt: at(3), claim: at(2) });
  row('r-claim-k', 't-ck', 'queued', { leaseEpoch: 4, createdAt: at(7), updatedAt: at(20) });
  row('r-claim-d', 't-cd', 'queued', { leaseEpoch: 4, createdAt: at(8), updatedAt: at(21) });
  row('r-taken', 't-ct', 'running', { leaseEpoch: 1, updatedAt: at(22) });
  row('r-renew-k', 't-rk', 'running', { leaseInstanceId: 'i1', leaseExpiresAt: S + 100_000 });
  row('r-renew-d', 't-rd', 'running', { leaseInstanceId: 'i1', leaseExpiresAt: S + 100_000 });
}

export function oracleClaim(
  fixture: Fixture,
  runId: string,
  instanceId: string,
  ttlMs: number,
): RunRecord | null {
  const row = fixture.db
    .update(runs)
    .set({
      status: 'running',
      leaseInstanceId: instanceId,
      leaseExpiresAt: Date.now() + ttlMs,
      leaseEpoch: sql`lease_epoch + 1`,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(runs.runId, runId), eq(runs.status, 'queued')))
    .returning()
    .get();
  return row ? rowToRecord(row) : null;
}

export function oracleRenewLease(
  fixture: Fixture,
  runId: string,
  instanceId: string,
  ttlMs: number,
): boolean {
  const row = fixture.db.get<{ run_id: string }>(
    sql`UPDATE runs SET lease_expires_at = ${Date.now() + ttlMs}, updated_at = ${new Date().toISOString()} WHERE run_id = ${runId} AND lease_instance_id = ${instanceId} AND lease_epoch = (SELECT lease_epoch FROM runs WHERE run_id = ${runId}) RETURNING run_id`,
  );
  return row !== undefined;
}

export function claimableWhere(before?: string): SQL | undefined {
  const base = and(eq(runs.status, 'queued'), isNull(runs.parentRunId), notWorkerClaimedRun());
  return before === undefined ? base : and(base, gt(runs.createdAt, before));
}

export function dueWhere(now: number): SQL | undefined {
  const due = [
    eq(runs.status, 'waiting'),
    sql`${runs.waitFireAt} IS NOT NULL`,
    lte(runs.waitFireAt, now),
  ];
  return and(...due);
}

export function waitingWhere(): SQL | undefined {
  return and(eq(runs.status, 'waiting'), sql`${runs.wakeKey} IS NOT NULL`);
}

export function staleWhere(now: number): SQL | undefined {
  const grace = DEFAULT_STALE_RUN_GRACE_MS;
  const stale = [
    eq(runs.status, 'running'),
    isNull(runs.parentRunId),
    sql`(${runs.leaseExpiresAt} IS NULL OR ${runs.leaseExpiresAt} < ${now - grace})`,
    lt(runs.updatedAt, new Date(now - grace).toISOString()),
    notWorkerClaimedRun(),
  ];
  return and(...stale);
}
