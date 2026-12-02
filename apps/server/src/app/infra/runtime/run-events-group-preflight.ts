import { and, eq, inArray } from 'drizzle-orm';
import { codedRunError } from 'harnesys';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable } from '../org-sqlite/schema/index.ts';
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
      ...(request.threadId === undefined ? {} : { threadId: request.threadId }),
    },
    lease,
  };
}

export function preflightRuns(
  tx: OrgSqliteDb,
  orgId: string,
  batch: QueuedAppend[],
  outcomes: Map<RunEventAppendOp, OpOutcome>,
): Map<string, RunPreflightRow> {
  const runIds = [...new Set(batch.map((entry) => entry.op.runId))];
  const rows = tx
    .select({
      runId: runsTable.runId,
      threadId: runsTable.threadId,
      status: runsTable.status,
      leaseEpoch: runsTable.leaseEpoch,
      lastSeq: runsTable.lastSeq,
      agentId: runsTable.agentId,
      agentName: runsTable.agentName,
    })
    .from(runsTable)
    .where(and(eq(runsTable.orgId, orgId), inArray(runsTable.runId, runIds)))
    .all();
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
