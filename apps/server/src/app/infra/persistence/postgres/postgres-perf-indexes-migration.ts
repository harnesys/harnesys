import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_PERF_INDEXES_MIGRATION: PostgresMigration = {
  version: '0103_perf_indexes',
  statements: [
    `CREATE INDEX IF NOT EXISTS run_events_org_thread_type_seq_idx
  ON run_events(org_id, thread_id, type, thread_seq)`,
    `CREATE INDEX IF NOT EXISTS threads_org_active_updated_idx
  ON threads(org_id, updated_at) WHERE archived_at IS NULL`,
    `CREATE INDEX IF NOT EXISTS actors_org_created_id_idx
  ON actors(org_id, created_at, id)`,
    `CREATE INDEX IF NOT EXISTS workflow_step_attempts_org_child_run_idx
  ON workflow_step_attempts(org_id, child_run_id) WHERE child_run_id IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS workflow_step_attempts_org_child_thread_idx
  ON workflow_step_attempts(org_id, child_thread_id) WHERE child_thread_id IS NOT NULL`,
  ],
};
