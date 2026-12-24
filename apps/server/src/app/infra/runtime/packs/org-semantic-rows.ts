import type { MemoryRecord, MemoryRecordSource, SemanticScope } from 'harnesys';
import { memoryEmbeddingState } from 'harnesys';
import type { Selectable } from 'kysely';
import type { MemoryFactsTable } from '../../persistence/schema/org-db.ts';

export const FACT_SCAN_LIMIT = 1000;

export function idOrder(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

export function toMemoryRecord(row: Selectable<MemoryFactsTable>): MemoryRecord {
  const embeddingModel = row.embedding === null ? null : row.embedding_model;
  return {
    id: row.id,
    scope: toSemanticScope(row.scope),
    text: row.text,
    key: row.key ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    source: toMemorySource(row.source),
    threadId: row.thread_id ?? undefined,
    accessCount: row.access_count,
    lastAccessedAt: row.last_accessed_at,
    importance: row.importance,
    ...(row.promoted_at === null || row.promoted_at === undefined
      ? {}
      : { promotedAt: row.promoted_at }),
    archivedAt: row.archived_at,
    supersededBy: row.superseded_by,
    embeddingModel,
    embeddingError: row.embed_error,
    embeddingState: memoryEmbeddingState({
      embeddingModel,
      embeddingError: row.embed_error,
    }),
  };
}

export function toSemanticScope(value: string): SemanticScope {
  return value === 'long' ? 'long' : 'session';
}

export function toMemorySource(value: string): MemoryRecordSource {
  return value === 'human' || value === 'compaction' ? value : 'agent';
}
