import type { MemoryTraceRow } from '@harnesys/contracts';
import { MemoryTriageVerdictSchema } from '@harnesys/contracts';
import { and, desc, eq, notInArray } from 'drizzle-orm';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { memoryTracesTable } from '../org-sqlite/schema/agent-memory.ts';

export const MEMORY_TRACES_KEEP = 200;

export class OrgMemoryTraceStore {
  constructor(private readonly db: OrgSqliteDb) {}

  recordAll(orgId: string, rows: MemoryTraceRow[]): void {
    if (rows.length === 0) {
      return;
    }
    this.db
      .insert(memoryTracesTable)
      .values(rows.map((row) => ({ ...row, orgId })))
      .run();
    for (const agentName of new Set(rows.map((row) => row.agentName))) {
      this.prune(orgId, agentName);
    }
  }

  list(orgId: string, agentName: string, limit: number): MemoryTraceRow[] {
    return this.db
      .select({
        id: memoryTracesTable.id,
        agentName: memoryTracesTable.agentName,
        factId: memoryTracesTable.factId,
        text: memoryTracesTable.text,
        importance: memoryTracesTable.importance,
        verdict: memoryTracesTable.verdict,
        probability: memoryTracesTable.probability,
        threshold: memoryTracesTable.threshold,
        model: memoryTracesTable.model,
        reason: memoryTracesTable.reason,
        instructions: memoryTracesTable.instructions,
        createdAt: memoryTracesTable.createdAt,
      })
      .from(memoryTracesTable)
      .where(and(eq(memoryTracesTable.orgId, orgId), eq(memoryTracesTable.agentName, agentName)))
      .orderBy(desc(memoryTracesTable.createdAt), desc(memoryTracesTable.id))
      .limit(limit)
      .all()
      .map((row) => ({ ...row, verdict: MemoryTriageVerdictSchema.parse(row.verdict) }));
  }

  private prune(orgId: string, agentName: string): void {
    const keep = this.db
      .select({ id: memoryTracesTable.id })
      .from(memoryTracesTable)
      .where(and(eq(memoryTracesTable.orgId, orgId), eq(memoryTracesTable.agentName, agentName)))
      .orderBy(desc(memoryTracesTable.createdAt), desc(memoryTracesTable.id))
      .limit(MEMORY_TRACES_KEEP);
    this.db
      .delete(memoryTracesTable)
      .where(
        and(
          eq(memoryTracesTable.orgId, orgId),
          eq(memoryTracesTable.agentName, agentName),
          notInArray(memoryTracesTable.id, keep),
        ),
      )
      .run();
  }
}
