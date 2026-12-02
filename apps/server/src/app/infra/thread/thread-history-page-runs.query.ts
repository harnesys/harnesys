import { type Kysely, sql, type Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { RunEventAgentRow } from '../runtime/run-event-rows.ts';
import { runEventRowsQuery } from '../runtime/run-event-rows.ts';

const SELF_SPAWN_TYPES = ['agent.spawned', 'agent.completed', 'agent.failed'];

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export interface HistoryRoot {
  run_id: string;
  start_seq: number;
}

export async function rootsBeforeOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  beforeThreadSeq: number | null,
  limit: number,
): Promise<HistoryRoot[]> {
  const result = await sql<HistoryRoot>`
    WITH starts AS (
      SELECT run_id, MIN(thread_seq) AS start_seq FROM run_events
      WHERE org_id = ${orgId}
        AND thread_id = ${threadId}
        AND ${beforeThreadSeq === null ? sql`TRUE` : sql`thread_seq < ${beforeThreadSeq}`}
      GROUP BY run_id
    )
    SELECT s.run_id AS run_id, s.start_seq AS start_seq
    FROM starts s
    JOIN runs r ON r.run_id = s.run_id
    WHERE r.org_id = ${orgId}
      AND r.thread_id = ${threadId}
      AND (r.parent_run_id IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM runs p WHERE p.run_id = r.parent_run_id AND p.org_id = ${orgId}))
    ORDER BY s.start_seq DESC
    LIMIT ${limit + 1}
  `.execute(executor);
  return result.rows;
}

export async function rootStartSeqOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  runId: string,
): Promise<number | null> {
  const row = await executor
    .selectFrom('run_events')
    .select(sql<number | null>`MIN(thread_seq)`.as('value'))
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return row?.value ?? null;
}

export async function runIdAtOrAfterOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  threadSeq: number,
): Promise<string | undefined> {
  const exact = await executor
    .selectFrom('run_events')
    .select('run_id')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '=', threadSeq)
    .limit(1)
    .executeTakeFirst();
  if (exact === undefined) {
    return undefined;
  }
  if (exact.run_id !== null) {
    return exact.run_id;
  }
  const next = await executor
    .selectFrom('run_events')
    .select('run_id')
    .where('org_id', '=', orgId)
    .where('thread_id', '=', threadId)
    .where('thread_seq', '>', threadSeq)
    .where('run_id', 'is not', null)
    .orderBy('thread_seq')
    .limit(1)
    .executeTakeFirst();
  return next?.run_id ?? undefined;
}

export async function rootRunIdOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  runId: string,
): Promise<string | undefined> {
  const result = await sql<{ run_id: string }>`
    WITH RECURSIVE chain(run_id, parent_run_id, depth) AS (
      SELECT run_id, parent_run_id, 0 FROM runs
      WHERE org_id = ${orgId} AND run_id = ${runId} AND thread_id = ${threadId}
      UNION ALL
      SELECT r.run_id, r.parent_run_id, c.depth + 1
      FROM runs r JOIN chain c ON r.run_id = c.parent_run_id
      WHERE r.org_id = ${orgId}
    )
    SELECT run_id FROM chain ORDER BY depth DESC LIMIT 1
  `.execute(executor);
  return result.rows[0]?.run_id;
}

export async function subtreeRunIdsOf(
  executor: OrgExecutor,
  orgId: string,
  rootIds: readonly string[],
): Promise<string[]> {
  if (rootIds.length === 0) {
    return [];
  }
  const ids = sql.join(rootIds.map((runId) => sql`${runId}`));
  const result = await sql<{ run_id: string }>`
    WITH RECURSIVE sub(run_id) AS (
      SELECT run_id FROM runs
      WHERE org_id = ${orgId} AND run_id IN (${ids})
      UNION ALL
      SELECT r.run_id FROM runs r JOIN sub ON r.parent_run_id = sub.run_id
      WHERE r.org_id = ${orgId}
    )
    SELECT run_id FROM sub
  `.execute(executor);
  return result.rows.map((row) => row.run_id);
}

export async function hiddenRunsBeforeOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  minThreadSeq: number,
): Promise<number> {
  const result = await sql<{ value: number }>`
    WITH starts AS (
      SELECT run_id, MIN(thread_seq) AS start_seq FROM run_events
      WHERE org_id = ${orgId} AND thread_id = ${threadId}
      GROUP BY run_id
    )
    SELECT COUNT(*) AS value
    FROM runs r
    JOIN starts s ON s.run_id = r.run_id
    WHERE r.org_id = ${orgId}
      AND r.thread_id = ${threadId}
      AND (r.parent_run_id IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM runs p WHERE p.run_id = r.parent_run_id AND p.org_id = ${orgId}))
      AND s.start_seq < ${minThreadSeq}
  `.execute(executor);
  return result.rows[0]?.value ?? 0;
}

export async function hasRootStartAfterOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  maxThreadSeq: number,
): Promise<boolean> {
  const result = await sql<{ hit: number }>`
    WITH starts AS (
      SELECT run_id, MIN(thread_seq) AS start_seq FROM run_events
      WHERE org_id = ${orgId} AND thread_id = ${threadId}
      GROUP BY run_id
    )
    SELECT 1 AS hit
    FROM runs r
    JOIN starts s ON s.run_id = r.run_id
    WHERE r.org_id = ${orgId}
      AND r.thread_id = ${threadId}
      AND (r.parent_run_id IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM runs p WHERE p.run_id = r.parent_run_id AND p.org_id = ${orgId}))
      AND s.start_seq > ${maxThreadSeq}
    LIMIT 1
  `.execute(executor);
  return result.rows.length > 0;
}

export async function straddlesRangeOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  fromThreadSeq: number,
  toThreadSeq: number,
): Promise<boolean> {
  const result = await sql<{ hit: number }>`
    SELECT 1 AS hit FROM run_events e
    WHERE e.org_id = ${orgId} AND e.thread_id = ${threadId}
    GROUP BY e.run_id
    HAVING (MIN(e.thread_seq) < ${fromThreadSeq} AND MAX(e.thread_seq) >= ${fromThreadSeq})
        OR (MIN(e.thread_seq) < ${toThreadSeq} AND MAX(e.thread_seq) >= ${toThreadSeq})
    LIMIT 1
  `.execute(executor);
  return result.rows.length > 0;
}

export async function parentRunIdOf(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
): Promise<string | null> {
  const row = await executor
    .selectFrom('runs')
    .select('parent_run_id')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return row?.parent_run_id ?? null;
}

export async function parentSelfSpawnRowsOf(
  executor: OrgExecutor,
  orgId: string,
  threadId: string,
  parentRunId: string,
  spawnId: string,
): Promise<RunEventAgentRow[]> {
  const rows = await runEventRowsQuery(executor)
    .where('run_events.org_id', '=', orgId)
    .where('run_events.thread_id', '=', threadId)
    .where('run_events.run_id', '=', parentRunId)
    .where('run_events.type', 'in', SELF_SPAWN_TYPES)
    .orderBy('run_events.thread_seq')
    .execute();
  return rows.filter((row) => spawnIdOf(row.metadata) === spawnId);
}

function spawnIdOf(metadata: string | null): unknown {
  if (metadata === null) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(metadata);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    return (parsed as Record<string, unknown>).spawnId;
  } catch {
    return undefined;
  }
}
