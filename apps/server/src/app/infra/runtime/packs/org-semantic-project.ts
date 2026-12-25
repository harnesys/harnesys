import { createHash } from 'node:crypto';
import type { MemoryScopeId } from 'harnesys';
import { formatFactIndexLine } from 'harnesys';
import { sql } from 'kysely';
import { recordMemoryRetrievals } from '../../memory/org-memory-retrieval.store.ts';
import type { OrgExecutor } from '../../org-sqlite/org-executor.ts';
import type { MemoryFactRow } from './org-semantic.facts.ts';

export async function touchFact(
  executor: OrgExecutor,
  id: string,
  orgId: string,
  now: string,
): Promise<void> {
  await executor
    .updateTable('memory_facts')
    .set({ last_accessed_at: now, access_count: sql`access_count + 1` })
    .where('id', '=', id)
    .where('org_id', '=', orgId)
    .execute();
}

export interface FactIndexProjection {
  rows: MemoryFactRow[];
  candidates: number;
  budgetTokens: number;
  clipChars: number;
  nowMs?: number;
  touchAccess?: boolean;
  retrievalLog?: boolean;
  runId?: string;
  query?: string;
  scores?: ReadonlyMap<string, { score?: number; similarity?: number }>;
}

export async function projectFactIndex(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  input: FactIndexProjection,
): Promise<string> {
  const { rows, budgetTokens, clipChars } = input;
  const now = new Date(input.nowMs ?? Date.now()).toISOString();
  const lines: string[] = [];
  const shownIds = new Set<string>();
  let spent = 0;
  for (const row of rows) {
    const line = formatFactIndexLine(
      {
        id: row.id,
        key: row.key ?? undefined,
        text: row.text,
        updatedAt: row.updated_at,
        accessCount: row.access_count,
      },
      clipChars,
    );
    const cost = Math.ceil(line.length / 4);
    if (spent + cost > budgetTokens) {
      break;
    }
    spent += cost;
    lines.push(line);
    shownIds.add(row.id);
    if (input.touchAccess === true) {
      await touchFact(executor, row.id, scopeId.orgId, now);
    }
  }
  if (input.retrievalLog === true) {
    const queryHash = createHash('sha1')
      .update(input.query ?? '')
      .digest('hex');
    await recordMemoryRetrievals(executor, {
      orgId: scopeId.orgId,
      agentName: scopeId.agentName,
      threadId: scopeId.threadId ?? null,
      runId: input.runId ?? null,
      kind: 'project',
      queryHash,
      entries: rows.map((row, index) => ({
        factId: row.id,
        score: input.scores?.get(row.id)?.score ?? null,
        similarity: input.scores?.get(row.id)?.similarity ?? null,
        rank: index + 1,
        shown: shownIds.has(row.id),
      })),
    });
  }
  if (lines.length > 0 && lines.length < input.candidates) {
    lines.push(
      `[memory index: ${lines.length} of ${input.candidates} facts shown; call memory_read action "get" for full text]`,
    );
  }
  return lines.join('\n');
}
