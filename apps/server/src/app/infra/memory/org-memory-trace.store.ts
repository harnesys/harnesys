import type { MemoryTraceRow } from '@harnesys/contracts';
import { MemoryTriageVerdictSchema } from '@harnesys/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export const MEMORY_TRACES_KEEP = 200;

export async function recordMemoryTraces(
  executor: OrgExecutor,
  orgId: string,
  rows: MemoryTraceRow[],
): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  await executor
    .insertInto('memory_traces')
    .values(rows.map((row) => ({ ...toTraceRow(row), org_id: orgId })))
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'agent_name', 'fact_id']).doUpdateSet((eb) => ({
        text: eb.ref('excluded.text'),
        importance: eb.ref('excluded.importance'),
        verdict: eb.ref('excluded.verdict'),
        probability: eb.ref('excluded.probability'),
        threshold: eb.ref('excluded.threshold'),
        model: eb.ref('excluded.model'),
        reason: eb.ref('excluded.reason'),
        instructions: eb.ref('excluded.instructions'),
        created_at: eb.ref('excluded.created_at'),
      })),
    )
    .execute();
  for (const agentName of new Set(rows.map((row) => row.agentName))) {
    await pruneTraces(executor, orgId, agentName);
  }
}

export async function listMemoryTraces(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  limit: number,
): Promise<MemoryTraceRow[]> {
  const rows = await executor
    .selectFrom('memory_traces')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    agentName: row.agent_name,
    factId: row.fact_id,
    text: row.text,
    importance: row.importance,
    verdict: MemoryTriageVerdictSchema.parse(row.verdict),
    probability: row.probability,
    threshold: row.threshold,
    model: row.model,
    reason: row.reason,
    instructions: row.instructions,
    createdAt: row.created_at,
  }));
}

async function pruneTraces(executor: OrgExecutor, orgId: string, agentName: string): Promise<void> {
  const keep = await executor
    .selectFrom('memory_traces')
    .select('id')
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(MEMORY_TRACES_KEEP)
    .execute();
  const ids = keep.map((row) => row.id);
  if (ids.length === 0) {
    return;
  }
  await executor
    .deleteFrom('memory_traces')
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .where('id', 'not in', ids)
    .execute();
}

function toTraceRow(row: MemoryTraceRow) {
  return {
    id: row.id,
    agent_name: row.agentName,
    fact_id: row.factId,
    text: row.text,
    importance: row.importance,
    verdict: row.verdict,
    probability: row.probability,
    threshold: row.threshold,
    model: row.model,
    reason: row.reason,
    instructions: row.instructions,
    created_at: row.createdAt,
  };
}
