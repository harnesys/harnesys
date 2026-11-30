import { and, count, eq, sql } from 'drizzle-orm';
import type { MemoryAgentStats } from '../../domain/agent/agent-memory.port.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import {
  memoryFactsTable,
  memoryPromotionsTable,
  memoryTracesTable,
} from '../org-sqlite/schema/agent-memory.ts';

function emptyStats(agentName: string): MemoryAgentStats {
  return {
    agentName,
    longFacts: 0,
    sessionFacts: 0,
    pendingPromotions: 0,
    lastTriageAt: null,
  };
}

export class OrgMemoryStatsStore {
  constructor(private readonly db: OrgSqliteDb) {}

  agentStats(orgId: string): MemoryAgentStats[] {
    const stats = new Map<string, MemoryAgentStats>();
    const statsOf = (agentName: string): MemoryAgentStats => {
      const existing = stats.get(agentName);
      if (existing !== undefined) {
        return existing;
      }
      const created = emptyStats(agentName);
      stats.set(agentName, created);
      return created;
    };
    for (const row of this.factCountsOf(orgId)) {
      const entry = statsOf(row.agentName);
      entry.longFacts = row.longFacts;
      entry.sessionFacts = row.sessionFacts;
    }
    for (const row of this.pendingCountsOf(orgId)) {
      statsOf(row.agentName).pendingPromotions = row.value;
    }
    for (const row of this.triageTimesOf(orgId)) {
      statsOf(row.agentName).lastTriageAt = row.lastTriageAt;
    }
    return [...stats.values()];
  }

  private factCountsOf(orgId: string) {
    return this.db
      .select({
        agentName: memoryFactsTable.agentName,
        longFacts: sql<number>`sum(case when ${memoryFactsTable.scope} = 'long' then 1 else 0 end)`,
        sessionFacts: sql<number>`sum(case when ${memoryFactsTable.scope} = 'session' then 1 else 0 end)`,
      })
      .from(memoryFactsTable)
      .where(eq(memoryFactsTable.orgId, orgId))
      .groupBy(memoryFactsTable.agentName)
      .all();
  }

  private pendingCountsOf(orgId: string) {
    return this.db
      .select({ agentName: memoryPromotionsTable.agentName, value: count() })
      .from(memoryPromotionsTable)
      .where(
        and(eq(memoryPromotionsTable.orgId, orgId), eq(memoryPromotionsTable.status, 'pending')),
      )
      .groupBy(memoryPromotionsTable.agentName)
      .all();
  }

  private triageTimesOf(orgId: string) {
    return this.db
      .select({
        agentName: memoryTracesTable.agentName,
        lastTriageAt: sql<string | null>`max(${memoryTracesTable.createdAt})`,
      })
      .from(memoryTracesTable)
      .where(eq(memoryTracesTable.orgId, orgId))
      .groupBy(memoryTracesTable.agentName)
      .all();
  }
}
