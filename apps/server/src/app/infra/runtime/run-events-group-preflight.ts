import { codedRunError } from 'harnesys';
import type { RunWriteExecutor } from './run-append-context.ts';
import type {
  OpOutcome,
  QueuedAppend,
  RunEventAppendOp,
  RunEventAppendRequest,
  RunGroupMeta,
} from './run-events-group-write.ts';

export interface RunPreflightRow {
  runId: string;
  threadId: string;
  status: string;
  leaseEpoch: number;
  lastSeq: number;
  agentId: string | null;
  agentName: string;
}

export function queuedAppendOf(request: RunEventAppendRequest): QueuedAppend {
  const lease =
    request.expectedEpoch === undefined
      ? null
      : { runId: request.runId, expectedEpoch: request.expectedEpoch };
  return {
    op: {
      runId: request.runId,
      events: request.events,
      resolve: request.resolve,
      reject: request.reject,
      advisorySeq: lease !== null,
      ...(lease === null ? {} : { expectedEpoch: lease.expectedEpoch }),
      ...(request.threadId === undefined ? {} : { threadId: request.threadId }),
    },
    lease,
  };
}

export async function preflightRuns(
  executor: RunWriteExecutor,
  orgId: string,
  batch: QueuedAppend[],
  outcomes: Map<RunEventAppendOp, OpOutcome>,
): Promise<Map<string, RunPreflightRow>> {
  const runIds = [...new Set(batch.map((entry) => entry.op.runId))];
  const rows = await executor
    .selectFrom('runs')
    .select([
      'run_id as runId',
      'thread_id as threadId',
      'status',
      'lease_epoch as leaseEpoch',
      'last_seq as lastSeq',
      'agent_id as agentId',
      'agent_name as agentName',
    ])
    .where('org_id', '=', orgId)
    .where('run_id', 'in', runIds)
    .execute();
  const byRun = new Map(rows.map((row) => [row.runId, row]));
  for (const entry of batch) {
    const lease = entry.lease;
    if (lease === null) {
      continue;
    }
    const row = byRun.get(lease.runId);
    if (row?.status !== 'running' || row.leaseEpoch !== lease.expectedEpoch) {
      outcomes.set(entry.op, {
        ok: false,
        error: codedRunError(
          'lease_stale',
          `run ${lease.runId} not executable by epoch ${lease.expectedEpoch}`,
        ),
      });
    }
  }
  return byRun;
}

export function metaOf(row: RunPreflightRow | undefined): RunGroupMeta | undefined {
  if (row === undefined) {
    return undefined;
  }
  return {
    threadId: row.threadId,
    agentName: row.agentName,
    ...(row.agentId === null ? {} : { agentId: row.agentId }),
  };
}
