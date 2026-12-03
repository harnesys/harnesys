import type {
  IntegrityCounts,
  IntegritySummary,
  MigrationSummary,
} from './types.ts';
import type { PgClient } from './database.ts';

const RUN_PATH_TABLES = [
  'threads',
  'runs',
  'run_events',
  'event_claims',
  'thread_members',
  'thread_read_states',
  'thread_message_queue',
];

interface CountRow {
  threads: number;
  runs: number;
  run_events: number;
  agent_run_events: number;
  claims: number;
  queue: number;
  thread_members: number;
  thread_read_states: number;
}

interface NumberRow {
  count: number;
}

interface MigrationRow {
  ledger: string;
  applied: number;
  latest: string;
}

async function scalar(client: PgClient, sql: string, params: unknown[]): Promise<number> {
  const result = await client.query<NumberRow>(sql, params);
  return result.rows[0]?.count ?? 0;
}

export async function collectIntegrity(
  client: PgClient,
  orgId: string,
  agentRunIds: readonly string[],
): Promise<IntegritySummary> {
  const countResult = await client.query<CountRow>(
    `SELECT
       (SELECT count(*)::int FROM threads WHERE org_id = $1) AS threads,
       (SELECT count(*)::int FROM runs WHERE org_id = $1) AS runs,
       (SELECT count(*)::int FROM run_events WHERE org_id = $1) AS run_events,
       (SELECT count(*)::int FROM run_events WHERE org_id = $1 AND run_id = ANY($2::text[])) AS agent_run_events,
       (SELECT count(*)::int FROM event_claims WHERE org_id = $1) AS claims,
       (SELECT count(*)::int FROM thread_message_queue WHERE org_id = $1) AS queue,
       (SELECT count(*)::int FROM thread_members WHERE org_id = $1) AS thread_members,
       (SELECT count(*)::int FROM thread_read_states WHERE org_id = $1) AS thread_read_states`,
    [orgId, agentRunIds],
  );
  const counts = countResult.rows[0];
  const seqGaps = await scalar(
    client,
    `SELECT count(*)::int AS count FROM (
       SELECT run_id, count(*)::int AS rows, min(seq)::int AS min_seq, max(seq)::int AS max_seq
       FROM run_events
       WHERE org_id = $1 AND run_id = ANY($2::text[]) AND seq IS NOT NULL
       GROUP BY run_id
     ) grouped
     WHERE grouped.rows <> grouped.max_seq OR grouped.min_seq <> 1`,
    [orgId, agentRunIds],
  );
  const runCounterMismatches = await scalar(
    client,
    `SELECT count(*)::int AS count
     FROM runs run
     LEFT JOIN (
       SELECT run_id, max(seq)::int AS max_seq
       FROM run_events
       WHERE org_id = $1 AND run_id IS NOT NULL
       GROUP BY run_id
     ) events ON events.run_id = run.run_id
     WHERE run.org_id = $1 AND run.run_id = ANY($2::text[])
       AND run.last_seq <> coalesce(events.max_seq, 0)`,
    [orgId, agentRunIds],
  );
  const threadCounterMismatches = await scalar(
    client,
    `SELECT count(*)::int AS count
     FROM threads thread
     LEFT JOIN (
       SELECT thread_id, max(thread_seq)::int AS max_seq
       FROM run_events
       WHERE org_id = $1
       GROUP BY thread_id
     ) events ON events.thread_id = thread.id
     WHERE thread.org_id = $1
       AND thread.last_thread_seq <> coalesce(events.max_seq, 0)`,
    [orgId],
  );
  const fkViolations = await scalar(
    client,
    `SELECT (
       (SELECT count(*) FROM runs run LEFT JOIN threads thread
          ON thread.org_id = run.org_id AND thread.id = run.thread_id
          WHERE run.org_id = $1 AND thread.id IS NULL) +
       (SELECT count(*) FROM run_events event LEFT JOIN threads thread
          ON thread.org_id = event.org_id AND thread.id = event.thread_id
          WHERE event.org_id = $1 AND thread.id IS NULL) +
       (SELECT count(*) FROM run_events event LEFT JOIN runs run
          ON run.org_id = event.org_id AND run.run_id = event.run_id
          WHERE event.org_id = $1 AND event.run_id IS NOT NULL AND run.run_id IS NULL) +
       (SELECT count(*) FROM event_claims claim LEFT JOIN runs run
          ON run.org_id = claim.org_id AND run.run_id = claim.run_id
          WHERE claim.org_id = $1 AND run.run_id IS NULL) +
       (SELECT count(*) FROM thread_message_queue queue LEFT JOIN threads thread
          ON thread.org_id = queue.org_id AND thread.id = queue.thread_id
          WHERE queue.org_id = $1 AND thread.id IS NULL) +
       (SELECT count(*) FROM thread_message_queue queue LEFT JOIN run_events event
          ON event.org_id = queue.org_id AND event.thread_id = queue.thread_id
          AND event.thread_seq = queue.thread_seq
          WHERE queue.org_id = $1 AND queue.thread_seq IS NOT NULL AND event.thread_seq IS NULL) +
       (SELECT count(*) FROM thread_members member LEFT JOIN threads thread
          ON thread.org_id = member.org_id AND thread.id = member.thread_id
          WHERE member.org_id = $1 AND thread.id IS NULL) +
       (SELECT count(*) FROM thread_members member LEFT JOIN actors actor
          ON actor.org_id = member.org_id AND actor.id = member.actor_id
          WHERE member.org_id = $1 AND actor.id IS NULL) +
       (SELECT count(*) FROM thread_read_states read_state LEFT JOIN threads thread
          ON thread.org_id = read_state.org_id AND thread.id = read_state.thread_id
          WHERE read_state.org_id = $1 AND thread.id IS NULL) +
       (SELECT count(*) FROM thread_read_states read_state LEFT JOIN actors actor
          ON actor.org_id = read_state.org_id AND actor.id = read_state.actor_id
          WHERE read_state.org_id = $1 AND actor.id IS NULL)
     )::int AS count`,
    [orgId],
  );
  const duplicateSeqs = await scalar(
    client,
    `SELECT count(*)::int AS count FROM (
       SELECT run_id, seq FROM run_events
       WHERE org_id = $1 AND run_id IS NOT NULL
       GROUP BY run_id, seq HAVING count(*) > 1
     ) duplicate`,
    [orgId],
  );
  const constraints = await scalar(
    client,
    `SELECT count(*)::int AS count
     FROM pg_constraint constraint_row
     JOIN pg_class table_row ON table_row.oid = constraint_row.conrelid
     JOIN pg_namespace schema_row ON schema_row.oid = table_row.relnamespace
     WHERE schema_row.nspname = current_schema()
       AND table_row.relname = ANY($1::text[])`,
    [RUN_PATH_TABLES],
  );
  const indexes = await scalar(
    client,
    `SELECT count(*)::int AS count FROM pg_indexes
     WHERE schemaname = current_schema() AND tablename = ANY($1::text[])`,
    [RUN_PATH_TABLES],
  );
  const migrationResult = await client.query<MigrationRow>(
    `SELECT 'org' AS ledger, count(*)::int AS applied, coalesce(max(version), '') AS latest
       FROM org_schema_migrations
     UNION ALL
     SELECT 'identity', count(*)::int, coalesce(max(version), '') FROM identity_schema_migrations
     UNION ALL
     SELECT 'machine', count(*)::int, coalesce(max(version), '') FROM machine_schema_migrations
     ORDER BY ledger`,
  );
  const migrations: MigrationSummary[] = migrationResult.rows.map((row) => ({
    ledger: row.ledger,
    applied: row.applied,
    latest: row.latest,
  }));
  const integrityCounts: IntegrityCounts = {
    threads: counts?.threads ?? 0,
    runs: counts?.runs ?? 0,
    runEvents: counts?.run_events ?? 0,
    agentRunEvents: counts?.agent_run_events ?? 0,
    claims: counts?.claims ?? 0,
    queue: counts?.queue ?? 0,
    threadMembers: counts?.thread_members ?? 0,
    threadReadStates: counts?.thread_read_states ?? 0,
  };
  const pass =
    seqGaps === 0 &&
    runCounterMismatches === 0 &&
    threadCounterMismatches === 0 &&
    fkViolations === 0 &&
    duplicateSeqs === 0;
  return {
    counts: integrityCounts,
    seqGaps,
    runCounterMismatches,
    threadCounterMismatches,
    fkViolations,
    duplicateSeqs,
    constraints,
    indexes,
    migrations,
    pass,
  };
}
