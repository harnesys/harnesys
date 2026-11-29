import { and, eq, isNull, ne, or, sql } from 'drizzle-orm';
import type { MemoryRecord, MemoryScopeId } from 'harnesys';
import { EMBEDDING_ERROR_PREVIEW_CHARS, MEMORY_EMBED_BATCH_SIZE } from '../../../../const.ts';
import type {
  MemoryIndexStats,
  MemoryReindexProgress,
  MemoryReindexResult,
} from '../../../domain/agent/agent-memory.port.ts';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { encodeEmbedding } from '../../knowledge/embedding-vec.ts';
import type { OrgSqliteDb } from '../../org-sqlite/org-sqlite-session.ts';
import { memoryFactsTable } from '../../org-sqlite/schema/agent-memory.ts';
import { toMemoryRecord } from './org-semantic-rows.ts';

export function storeEmbedding(db: OrgSqliteDb, id: string, vec: number[], model: string): void {
  db.update(memoryFactsTable)
    .set({ embedding: encodeEmbedding(vec), embeddingModel: model, embedError: null })
    .where(eq(memoryFactsTable.id, id))
    .run();
}

export function storeEmbeddingFailure(db: OrgSqliteDb, id: string, error: unknown): string {
  const message = error instanceof Error && error.message ? error.message : 'embedding failed';
  const preview = message.slice(0, EMBEDDING_ERROR_PREVIEW_CHARS);
  db.update(memoryFactsTable)
    .set({ embedding: null, embeddingModel: null, embedError: preview })
    .where(eq(memoryFactsTable.id, id))
    .run();
  return preview;
}

export function indexStatsOf(
  db: OrgSqliteDb,
  model: string | undefined,
  orgId: string,
  agentName?: string,
): MemoryIndexStats {
  const filters = [eq(memoryFactsTable.orgId, orgId), isNull(memoryFactsTable.supersededBy)];
  if (agentName !== undefined) {
    filters.push(eq(memoryFactsTable.agentName, agentName));
  }
  const rows = db
    .select({
      embeddingModel: memoryFactsTable.embeddingModel,
      embedError: memoryFactsTable.embedError,
      hasEmbedding: sql<number>`case when ${memoryFactsTable.embedding} is null then 0 else 1 end`,
    })
    .from(memoryFactsTable)
    .where(and(...filters))
    .all();
  let current = 0;
  let stale = 0;
  let missing = 0;
  let failed = 0;
  for (const row of rows) {
    if (row.hasEmbedding === 0) {
      missing += 1;
      if (row.embedError !== null) {
        failed += 1;
      }
    } else if (model === undefined || row.embeddingModel !== model) {
      stale += 1;
    } else {
      current += 1;
    }
  }
  return { model: model ?? null, total: rows.length, current, stale, missing, failed };
}

export interface MemoryReindexAllInput {
  db: OrgSqliteDb;
  embeddings: EmbeddingsPort | undefined;
  model: string;
  orgId: string;
  agentName: string;
  onProgress?: (progress: MemoryReindexProgress) => void;
}

export async function reindexAllFacts(input: MemoryReindexAllInput): Promise<MemoryReindexResult> {
  const { db, embeddings, model, orgId, agentName, onProgress } = input;
  if (embeddings === undefined) {
    return { model, reindexed: 0, failed: 0 };
  }
  const rows = db
    .select({ id: memoryFactsTable.id, text: memoryFactsTable.text })
    .from(memoryFactsTable)
    .where(
      and(
        eq(memoryFactsTable.orgId, orgId),
        eq(memoryFactsTable.agentName, agentName),
        isNull(memoryFactsTable.supersededBy),
        or(
          isNull(memoryFactsTable.embedding),
          isNull(memoryFactsTable.embeddingModel),
          ne(memoryFactsTable.embeddingModel, model),
        ),
      ),
    )
    .all();
  let reindexed = 0;
  let failed = 0;
  onProgress?.({ model, total: rows.length, done: 0, failed: 0 });
  for (let i = 0; i < rows.length; i += MEMORY_EMBED_BATCH_SIZE) {
    const batch = rows.slice(i, i + MEMORY_EMBED_BATCH_SIZE);
    try {
      const vectors = await embeddings.embed(batch.map((row) => row.text));
      batch.forEach((row, index) => {
        const vec = vectors[index];
        if (vec === undefined) {
          failed += 1;
          storeEmbeddingFailure(db, row.id, new Error('no embedding returned'));
          return;
        }
        storeEmbedding(db, row.id, vec, model);
        reindexed += 1;
      });
    } catch {
      for (const row of batch) {
        try {
          const [vec] = await embeddings.embed([row.text]);
          if (vec === undefined) {
            failed += 1;
            storeEmbeddingFailure(db, row.id, new Error('no embedding returned'));
            continue;
          }
          storeEmbedding(db, row.id, vec, model);
          reindexed += 1;
        } catch (singleError) {
          failed += 1;
          storeEmbeddingFailure(db, row.id, singleError);
        }
      }
    }
    onProgress?.({ model, total: rows.length, done: reindexed, failed });
  }
  return { model, reindexed, failed };
}

export async function reindexFact(
  db: OrgSqliteDb,
  embeddings: EmbeddingsPort | undefined,
  model: string,
  scopeId: MemoryScopeId,
  id: string,
): Promise<MemoryRecord | null> {
  const row = db
    .select()
    .from(memoryFactsTable)
    .where(
      and(
        eq(memoryFactsTable.id, id),
        eq(memoryFactsTable.orgId, scopeId.orgId),
        eq(memoryFactsTable.agentName, scopeId.agentName),
      ),
    )
    .get();
  if (!row) {
    return null;
  }
  if (embeddings === undefined) {
    return toMemoryRecord(row);
  }
  let vectors: number[][];
  try {
    vectors = await embeddings.embed([row.text]);
  } catch (error) {
    storeEmbeddingFailure(db, id, error);
    throw error;
  }
  const [vec] = vectors;
  if (vec === undefined) {
    storeEmbeddingFailure(db, id, new Error('no embedding returned'));
    return { ...toMemoryRecord(row), embeddingError: 'no embedding returned' };
  }
  storeEmbedding(db, id, vec, model);
  return { ...toMemoryRecord(row), embeddingModel: model, embeddingError: null };
}
