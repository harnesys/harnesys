import type { SessionEvent } from 'harnesys';
import type { Kysely } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { rowToEvent } from './sqlite-thread-truncate.ts';

export interface RunEventAgentRow {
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
  agent_id: string | null;
  agent_name: string | null;
}

const RUN_EVENT_AGENT_COLUMNS = [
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
  'runs.agent_id',
  'runs.agent_name',
] as const;

export function runEventRowsQuery(kysely: Kysely<OrgDB>) {
  return kysely
    .selectFrom('run_events')
    .leftJoin('runs', 'runs.run_id', 'run_events.run_id')
    .select(RUN_EVENT_AGENT_COLUMNS);
}

export function runEventRowToSessionEvent(row: RunEventAgentRow): SessionEvent {
  return rowToEvent(
    {
      orgId: row.org_id,
      threadId: row.thread_id,
      threadSeq: row.thread_seq,
      runId: row.run_id,
      seq: row.seq,
      type: row.type,
      timestamp: row.timestamp,
      metadata: row.metadata,
      clientEventId: row.client_event_id,
      conversational: row.conversational,
    },
    { id: row.agent_id, name: row.agent_name },
  );
}

export function rowsToSessionEvents(rows: readonly RunEventAgentRow[]): SessionEvent[] {
  return rows.map(runEventRowToSessionEvent);
}
