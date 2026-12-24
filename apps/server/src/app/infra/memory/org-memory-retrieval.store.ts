import type { MemoryRetrievalKind, MemoryRetrievalRow } from '@harnesys/contracts';
import { MemoryRetrievalKindSchema } from '@harnesys/contracts';
import type { OrgExecutor } from './org-memory-trace.store.ts';

export interface RetrievalLogEntry {
  factId: string;
  score?: number | null;
  similarity?: number | null;
  rank: number;
  shown: boolean;
}

export interface RetrievalLogInput {
  orgId: string;
  agentName: string;
  threadId?: string | null;
  runId?: string | null;
  kind: MemoryRetrievalKind;
  queryHash: string;
  entries: RetrievalLogEntry[];
}

export async function recordMemoryRetrievals(
  executor: OrgExecutor,
  input: RetrievalLogInput,
): Promise<void> {
  if (input.entries.length === 0) {
    return;
  }
  const createdAt = new Date().toISOString();
  await executor
    .insertInto('memory_retrievals')
    .values(
      input.entries.map((entry) => ({
        id: crypto.randomUUID(),
        org_id: input.orgId,
        agent_name: input.agentName,
        thread_id: input.threadId ?? null,
        run_id: input.runId ?? null,
        kind: input.kind,
        query_hash: input.queryHash,
        fact_id: entry.factId,
        score: entry.score ?? null,
        similarity: entry.similarity ?? null,
        rank: entry.rank,
        shown: entry.shown ? 1 : 0,
        created_at: createdAt,
      })),
    )
    .execute();
}

export async function listMemoryRetrievals(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  query: { limit?: number; since?: string } = {},
): Promise<MemoryRetrievalRow[]> {
  const base = executor
    .selectFrom('memory_retrievals')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName);
  const filtered = query.since === undefined ? base : base.where('created_at', '>=', query.since);
  const rows = await filtered
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(query.limit ?? 100)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    agentName: row.agent_name,
    threadId: row.thread_id,
    runId: row.run_id,
    kind: MemoryRetrievalKindSchema.parse(row.kind),
    queryHash: row.query_hash,
    factId: row.fact_id,
    score: row.score,
    similarity: row.similarity,
    rank: row.rank,
    shown: row.shown,
    createdAt: row.created_at,
  }));
}

export async function purgeRetrievalsBefore(
  executor: OrgExecutor,
  orgId: string,
  beforeIso: string,
  agentName?: string,
): Promise<number> {
  const base = executor
    .deleteFrom('memory_retrievals')
    .where('org_id', '=', orgId)
    .where('created_at', '<', beforeIso);
  const result = await (agentName === undefined
    ? base
    : base.where('agent_name', '=', agentName)
  ).executeTakeFirst();
  return Number(result.numDeletedRows);
}
