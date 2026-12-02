import { sql, type Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export interface RunEventAllocationInput {
  runId: string;
  threadId: string | null;
  count: number;
  conversational: number;
  leaseEpoch: number | null;
}

export interface RunEventRunAllocation {
  lastSeq: number;
  threadId: string;
  agentId: string | null;
  agentName: string;
}

interface AllocationRow {
  kind: string;
  id: string;
  seq: number | null;
  thread_id: string | null;
  agent_id: string | null;
  agent_name: string | null;
}

export interface RunEventAllocationResult {
  runs: Map<string, RunEventRunAllocation>;
  threads: Map<string, number>;
}

export class BatchAllocationMissingError extends Error {}

export async function allocateRunEventSequences(
  trx: Transaction<OrgDB>,
  orgId: string,
  inputs: readonly RunEventAllocationInput[],
  now: string,
): Promise<RunEventAllocationResult> {
  if (inputs.length === 0) {
    return { runs: new Map(), threads: new Map() };
  }
  const result = await sql<AllocationRow>`
    WITH input AS (
      SELECT *
      FROM unnest(
        ${inputs.map((input) => input.runId)}::text[],
        ${inputs.map((input) => input.threadId)}::text[],
        ${inputs.map((input) => input.count)}::int[],
        ${inputs.map((input) => input.conversational)}::int[],
        ${inputs.map((input) => input.leaseEpoch)}::int[]
      ) AS t(run_id, thread_id, delta, conv, lease_epoch)
    ),
    run_alloc AS (
      UPDATE runs AS r
      SET last_seq = r.last_seq + a.total,
          updated_at = ${now}
      FROM (
        SELECT run_id, sum(delta)::int AS total, min(lease_epoch)::int AS lease_epoch
        FROM input
        GROUP BY run_id
      ) AS a
      WHERE r.org_id = ${orgId}
        AND r.run_id = a.run_id
        AND (a.lease_epoch IS NULL OR (r.lease_epoch = a.lease_epoch AND r.status = 'running'))
      RETURNING r.run_id, r.thread_id, r.agent_id, r.agent_name, r.last_seq
    ),
    thread_deltas AS (
      SELECT coalesce(i.thread_id, r.thread_id) AS thread_id,
             sum(i.delta)::int AS total,
             sum(i.conv)::int AS conv
      FROM input AS i
      JOIN run_alloc AS r ON r.run_id = i.run_id
      GROUP BY 1
    ),
    locked AS (
      SELECT t.id
      FROM threads AS t
      JOIN thread_deltas AS d ON d.thread_id = t.id
      WHERE t.org_id = ${orgId}
      ORDER BY t.id
      FOR UPDATE OF t
    ),
    thread_alloc AS (
      UPDATE threads AS t
      SET last_thread_seq = t.last_thread_seq + d.total,
          conversation_count = t.conversation_count + d.conv
      FROM thread_deltas AS d
      JOIN locked AS l ON l.id = d.thread_id
      WHERE t.org_id = ${orgId}
        AND t.id = d.thread_id
      RETURNING t.id, t.last_thread_seq
    )
    SELECT 'run' AS kind, run_id AS id, last_seq AS seq, thread_id, agent_id, agent_name
    FROM run_alloc
    UNION ALL
    SELECT 'thread' AS kind, id, last_thread_seq AS seq, NULL, NULL, NULL
    FROM thread_alloc
  `.execute(trx);
  const runs = new Map<string, RunEventRunAllocation>();
  const threads = new Map<string, number>();
  for (const row of result.rows) {
    if (row.kind === 'run') {
      if (row.thread_id === null || row.agent_name === null || row.seq === null) {
        throw new BatchAllocationMissingError(`run ${row.id} allocation row is incomplete`);
      }
      runs.set(row.id, {
        lastSeq: row.seq,
        threadId: row.thread_id,
        agentId: row.agent_id,
        agentName: row.agent_name,
      });
    } else if (row.kind === 'thread' && row.seq !== null) {
      threads.set(row.id, row.seq);
    }
  }
  if (runs.size !== inputs.length || threads.size === 0) {
    throw new BatchAllocationMissingError('run event batch allocation returned partial rows');
  }
  return { runs, threads };
}
