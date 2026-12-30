import { Database } from 'bun:sqlite';
import { spyOn } from 'bun:test';
import { and, eq, gt, isNull, lt, lte, or, type SQL, sql } from 'drizzle-orm';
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
import { PendingCheckpointStore } from '../../runtime/pending-checkpoint.store.ts';
import {
  DEFAULT_STALE_RUN_GRACE_MS,
  SqliteRunLifecycleStore,
} from '../../runtime/sqlite-run-lifecycle.adapter.ts';
import { rowToRecord } from '../../runtime/sqlite-run-records.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { createBunSqliteKysely } from './bun-sqlite-dialect.ts';
import { sessionOfOrg, transactionStoreOf } from './persistence-session.fixture.ts';

export const NOW = '2026-11-05T00:00:00.000Z';
export const ORG_ID = 'org-parity';
export const OTHER_ORG_ID = 'org-parity-other';
export const TIMESTAMP = 1762300800000;

const runs = schema.runsTable;
const INSERT_CLAIM_SQL =
  'INSERT INTO event_claims (run_id, org_id, node_id, lease_until, token, done_at) VALUES (?, ?, ?, ?, ?, ?)';
const ENSURE_THREAD_SQL = `INSERT OR IGNORE INTO threads (id, org_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`;

export const RUN_COLUMNS =
  'run_id org_id thread_id agent_id agent_name status interrupt_id wait_fire_at wake_key parent_run_id attempt lease_instance_id lease_expires_at lease_epoch last_seq start_thread_seq end_thread_seq root_run_id started_by_user_id via on_node_id environment purpose trigger_instance_id stop_reason started_at created_at updated_at'.split(
    ' ',
  );

export const RUN_EVENT_COLUMNS =
  'org_id thread_id thread_seq run_id seq type timestamp metadata client_event_id conversational'.split(
    ' ',
  );

export const THREAD_COLUMNS =
  'id org_id title kind auto_reply_agent_id policy last_thread_seq conversation_count parent_thread_id fork_at inherited_event_count metadata issue_id run_profile_id run_directory workspace_ref created_at updated_at visibility dm_key archived_at'.split(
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
  };
}

export function runValues(
  runId: string,
  threadId: string,
  orgId: string = ORG_ID,
): InsertObject<OrgDB, 'runs'> {
  return {
    run_id: runId,
    org_id: orgId,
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
  orgId: string = ORG_ID,
): InsertObject<OrgDB, 'run_events'> {
  return {
    org_id: orgId,
    thread_id: threadId,
    thread_seq: threadSeq,
    type: 'agent.started',
    timestamp: TIMESTAMP,
    metadata: JSON.stringify({ agentName: 'coder' }),
  };
}

export function insertThreadWithDrizzle(
  fixture: Fixture,
  id: string,
  orgId: string = ORG_ID,
): void {
  fixture.db
    .insert(schema.threadsTable)
    .values({
      id,
      orgId,
      title: `Thread ${id}`,
      createdAt: NOW,
      updatedAt: NOW,
    })
    .run();
}

export function insertRunWithDrizzle(
  fixture: Fixture,
  runId: string,
  threadId: string,
  orgId: string = ORG_ID,
): void {
  fixture.db
    .insert(runs)
    .values({
      runId,
      orgId,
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
  orgId: string = ORG_ID,
): void {
  fixture.db
    .insert(schema.runEventsTable)
    .values({
      orgId,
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

export interface RunSeed {
  runId: string;
  orgId?: string;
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

export function insertRunSeed(fixture: Fixture, seed: RunSeed): void {
  const { claim, ...row } = seed;
  const orgId = row.orgId ?? ORG_ID;
  fixture.sqlite.query(ENSURE_THREAD_SQL).run(row.threadId, orgId, row.threadId, NOW, NOW);
  fixture.db
    .insert(runs)
    .values({
      ...row,
      orgId,
      agentName: 'coder',
      createdAt: row.createdAt ?? NOW,
      updatedAt: row.updatedAt ?? NOW,
    })
    .run();
  if (claim !== undefined) {
    const token = `token-${row.runId}`;
    fixture.sqlite.query(INSERT_CLAIM_SQL).run(row.runId, orgId, 'node-1', NOW, token, claim);
  }
}

export function runLifecycleOf(fixture: Fixture, orgId: string = ORG_ID): SqliteRunLifecycleStore {
  return new SqliteRunLifecycleStore({
    session: fixture.handle,
    orgId,
    transactions: transactionStoreOf(sessionOfOrg(fixture.handle, orgId)),
    checkpoints: new PendingCheckpointStore(orgId),
    appendWithinTx: () => [],
  });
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
    .where(and(eq(runs.orgId, ORG_ID), eq(runs.runId, runId), eq(runs.status, 'queued')))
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
    sql`UPDATE runs SET lease_expires_at = ${Date.now() + ttlMs}, updated_at = ${new Date().toISOString()} WHERE org_id = ${ORG_ID} AND run_id = ${runId} AND lease_instance_id = ${instanceId} AND lease_epoch = (SELECT lease_epoch FROM runs WHERE org_id = ${ORG_ID} AND run_id = ${runId}) RETURNING run_id`,
  );
  return row !== undefined;
}

function notWorkerClaimedRun(): SQL {
  return sql`NOT EXISTS (
    SELECT 1 FROM ${schema.eventClaimsTable}
    WHERE ${schema.eventClaimsTable.runId} = ${runs.runId}
      AND ${schema.eventClaimsTable.orgId} = ${runs.orgId}
      AND ${schema.eventClaimsTable.doneAt} IS NULL
  )`;
}

export function claimableWhere(before?: string): SQL | undefined {
  const base = and(
    eq(runs.orgId, ORG_ID),
    eq(runs.status, 'queued'),
    or(isNull(runs.parentRunId), gt(runs.attempt, 1)),
    notWorkerClaimedRun(),
  );
  return before === undefined ? base : and(base, gt(runs.createdAt, before));
}

export function dueWhere(now: number): SQL | undefined {
  const due = [
    eq(runs.orgId, ORG_ID),
    eq(runs.status, 'waiting'),
    sql`${runs.waitFireAt} IS NOT NULL`,
    lte(runs.waitFireAt, now),
  ];
  return and(...due);
}

export function waitingWhere(): SQL | undefined {
  return and(eq(runs.orgId, ORG_ID), eq(runs.status, 'waiting'), sql`${runs.wakeKey} IS NOT NULL`);
}

export function staleWhere(now: number): SQL | undefined {
  const grace = DEFAULT_STALE_RUN_GRACE_MS;
  const stale = [
    eq(runs.orgId, ORG_ID),
    eq(runs.status, 'running'),
    isNull(runs.parentRunId),
    sql`(${runs.leaseExpiresAt} IS NULL OR ${runs.leaseExpiresAt} < ${now - grace})`,
    lt(runs.updatedAt, new Date(now - grace).toISOString()),
    notWorkerClaimedRun(),
  ];
  return and(...stale);
}
