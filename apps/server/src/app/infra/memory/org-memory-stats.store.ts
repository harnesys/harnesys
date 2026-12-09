import { sql } from 'kysely';
import type { MemoryAgentStats } from '../../domain/agent/agent-memory.port.ts';
import type { OrgExecutor } from './org-memory-promotion.store.ts';

interface FactCountRow {
  agent_name: string;
  long_facts: number | string;
  session_facts: number | string;
}

interface PendingCountRow {
  agent_name: string;
  pending: number | string;
}

interface TriageRow {
  agent_name: string;
  last_triage_at: string | null;
}

export async function memoryAgentStats(
  executor: OrgExecutor,
  orgId: string,
): Promise<MemoryAgentStats[]> {
  const stats = new Map<string, MemoryAgentStats>();
  const statsOf = (agentName: string): MemoryAgentStats => {
    const existing = stats.get(agentName);
    if (existing !== undefined) {
      return existing;
    }
    const created: MemoryAgentStats = {
      agentName,
      longFacts: 0,
      sessionFacts: 0,
      pendingPromotions: 0,
      lastTriageAt: null,
    };
    stats.set(agentName, created);
    return created;
  };
  const factCounts = await executor
    .selectFrom('memory_facts')
    .select([
      'agent_name',
      sql<number | string>`sum(case when scope = 'long' then 1 else 0 end)`.as('long_facts'),
      sql<number | string>`sum(case when scope = 'session' then 1 else 0 end)`.as('session_facts'),
    ])
    .where('org_id', '=', orgId)
    .where('superseded_by', 'is', null)
    .where('archived_at', 'is', null)
    .groupBy('agent_name')
    .execute();
  for (const row of factCounts as FactCountRow[]) {
    const entry = statsOf(row.agent_name);
    entry.longFacts = Number(row.long_facts);
    entry.sessionFacts = Number(row.session_facts);
  }
  const pendingCounts = await executor
    .selectFrom('memory_promotions')
    .select(['agent_name', sql<number | string>`count(*)`.as('pending')])
    .where('org_id', '=', orgId)
    .where('status', '=', 'pending')
    .groupBy('agent_name')
    .execute();
  for (const row of pendingCounts as PendingCountRow[]) {
    statsOf(row.agent_name).pendingPromotions = Number(row.pending);
  }
  const triageTimes = await executor
    .selectFrom('memory_traces')
    .select(['agent_name', sql<string | null>`max(created_at)`.as('last_triage_at')])
    .where('org_id', '=', orgId)
    .groupBy('agent_name')
    .execute();
  for (const row of triageTimes as TriageRow[]) {
    statsOf(row.agent_name).lastTriageAt = row.last_triage_at;
  }
  return [...stats.values()];
}
