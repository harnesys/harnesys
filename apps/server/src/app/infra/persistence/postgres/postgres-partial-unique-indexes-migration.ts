import type { PostgresMigration } from './postgres-migration-runner.ts';

export const ORG_PARTIAL_UNIQUE_INDEXES_MIGRATION: PostgresMigration = {
  version: '0102_partial_unique_indexes',
  statements: [
    `CREATE UNIQUE INDEX IF NOT EXISTS host_jobs_org_host_running
  ON host_jobs(org_id, host_id) WHERE state = 'running'`,
    `CREATE UNIQUE INDEX IF NOT EXISTS thread_message_queue_client_idx
  ON thread_message_queue(org_id, thread_id, client_event_id)
  WHERE client_event_id IS NOT NULL`,
  ],
};
