import { Database } from 'bun:sqlite';
import { spyOn } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { InsertObject, Kysely } from 'kysely';
import {
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_THREADS_SQL,
} from '../../org-sqlite/org-sql.ts';
import type { OrgSqliteDb } from '../../org-sqlite/org-sqlite-session.ts';
import * as schema from '../../org-sqlite/schema/index.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { createBunSqliteKysely } from './bun-sqlite-dialect.ts';

export const NOW = '2026-11-05T00:00:00.000Z';
export const ORG_ID = 'org-parity';
export const TIMESTAMP = 1762300800000;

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
  return {
    sqlite,
    db: drizzle(sqlite, { schema }),
    kysely: createBunSqliteKysely<OrgDB>(sqlite),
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
    .insert(schema.runsTable)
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
