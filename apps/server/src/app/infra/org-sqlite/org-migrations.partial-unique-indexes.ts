import type { Database } from 'bun:sqlite';
import { tableHasColumns } from './org-migrations.columns.ts';
import { DEDUPE_RUNNING_HOST_JOBS_SQL, HOST_JOBS_RUNNING_INDEX_SQL } from './org-sql-hosts.ts';
import {
  DEDUPE_THREAD_MESSAGE_QUEUE_CLIENT_SQL,
  THREAD_MESSAGE_QUEUE_CLIENT_INDEX_SQL,
} from './org-sql-thread-message-queue.ts';

export const PARTIAL_UNIQUE_INDEXES_MIGRATION_VERSION = '0102_partial_unique_indexes';

export function applyPartialUniqueIndexesMigration(sqlite: Database): void {
  if (
    tableHasColumns(sqlite, 'host_jobs', [
      'id',
      'org_id',
      'host_id',
      'state',
      'error',
      'started_at',
      'finished_at',
    ])
  ) {
    sqlite.exec(DEDUPE_RUNNING_HOST_JOBS_SQL);
    sqlite.exec(HOST_JOBS_RUNNING_INDEX_SQL);
  }
  if (
    tableHasColumns(sqlite, 'thread_message_queue', [
      'item_id',
      'org_id',
      'thread_id',
      'client_event_id',
      'queued_at',
      'delivered_at',
    ])
  ) {
    sqlite.exec(DEDUPE_THREAD_MESSAGE_QUEUE_CLIENT_SQL);
    sqlite.exec(THREAD_MESSAGE_QUEUE_CLIENT_INDEX_SQL);
  }
}
