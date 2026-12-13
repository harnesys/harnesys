import type { SessionEvent } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { rowToEvent } from './sqlite-thread-truncate.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface RunEventRow {
  org_id: string;
  thread_id: string;
  thread_seq: number;
  run_id: string | null;
  seq: number | null;
  type: string;
  timestamp: number;
  metadata: string | null;
  client_event_id: string | null;
  conversational: number;
}

const RUN_EVENT_COLUMNS = [
  'run_events.org_id',
  'run_events.thread_id',
  'run_events.thread_seq',
  'run_events.run_id',
  'run_events.seq',
  'run_events.type',
  'run_events.timestamp',
  'run_events.metadata',
  'run_events.client_event_id',
  'run_events.conversational',
] as const;

export function runEventRowsQuery(executor: OrgExecutor) {
  return executor.selectFrom('run_events').select(RUN_EVENT_COLUMNS);
}

export function runEventRowToSessionEvent(row: RunEventRow): SessionEvent {
  return rowToEvent({
    threadSeq: row.thread_seq,
    runId: row.run_id,
    seq: row.seq,
    type: row.type,
    metadata: row.metadata,
    conversational: row.conversational,
    at: row.timestamp,
  });
}

export function rowsToSessionEvents(rows: readonly RunEventRow[]): SessionEvent[] {
  return rows.map(runEventRowToSessionEvent);
}
