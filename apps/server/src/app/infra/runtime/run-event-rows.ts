import type { SessionEvent } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { rowToEvent } from './sqlite-thread-truncate.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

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

export function runEventRowsQuery(executor: OrgExecutor) {
  return executor
    .selectFrom('run_events')
    .leftJoin('runs', (join) =>
      join
        .onRef('runs.run_id', '=', 'run_events.run_id')
        .onRef('runs.org_id', '=', 'run_events.org_id'),
    )
    .select(RUN_EVENT_AGENT_COLUMNS);
}

export function runEventRowToSessionEvent(row: RunEventAgentRow): SessionEvent {
  return rowToEvent(
    {
      threadSeq: row.thread_seq,
      runId: row.run_id,
      seq: row.seq,
      type: row.type,
      metadata: row.metadata,
      conversational: row.conversational,
    },
    { id: row.agent_id, name: row.agent_name },
  );
}

export function rowsToSessionEvents(rows: readonly RunEventAgentRow[]): SessionEvent[] {
  return rows.map(runEventRowToSessionEvent);
}
