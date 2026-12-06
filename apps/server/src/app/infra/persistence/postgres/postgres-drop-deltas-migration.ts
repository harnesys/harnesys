import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_DROP_DELTA_EVENTS_MIGRATION: PostgresMigration = {
  version: '0057_drop_delta_events',
  statements: [
    "DELETE FROM run_events WHERE type IN ('text-delta', 'reasoning-delta')",
    `UPDATE runs SET
  start_thread_seq = COALESCE((
    SELECT MIN(e.thread_seq) FROM run_events e
    WHERE e.org_id = runs.org_id AND e.run_id = runs.run_id
  ), 0),
  end_thread_seq = CASE WHEN status IN ('completed', 'failed', 'cancelled', 'dead_lettered')
    THEN (SELECT MAX(e.thread_seq) FROM run_events e
          WHERE e.org_id = runs.org_id AND e.run_id = runs.run_id)
    ELSE NULL
  END`,
  ],
};
