import type { Selectable } from 'kysely';
import type { ThreadActiveRun, ThreadActiveRunStatus } from '../../domain/thread/thread.ts';
import { runAttributionOf } from '../org-sqlite/run-attribution.ts';
import type { RunsTable } from '../persistence/schema/org-db.ts';

export const ACTIVE_RUN_STATUSES: ThreadActiveRunStatus[] = [
  'queued',
  'running',
  'needs_input',
  'waiting',
];

export function toActiveRun(row: Selectable<RunsTable>): ThreadActiveRun {
  const status = row.status as ThreadActiveRunStatus;
  const attribution = runAttributionOf({
    startedByUserId: row.started_by_user_id,
    via: row.via,
    onNodeId: row.on_node_id,
  });
  const lease =
    row.lease_expires_at === null || row.lease_expires_at === undefined
      ? {}
      : { leaseExpiresAt: row.lease_expires_at };
  return {
    runId: row.run_id,
    threadId: row.thread_id,
    status,
    ...lease,
    startedByUserId: attribution.startedByUserId,
    via: attribution.via,
    onNodeId: attribution.onNodeId ?? null,
  };
}
