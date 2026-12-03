import { decodeEmbedding } from '../../knowledge/embedding-vec.ts';
import type { OrgExecutor } from '../../knowledge/knowledge-index-settings.ts';
import { type KnowledgeVectorInput, upsertKnowledgeVectors } from './knowledge-chunk-store.ts';

export interface VectorRebuildReport {
  readonly rebuilt: number;
  readonly missing: number;
}

const VECTOR_REBUILD_BATCH = 500;

export async function rebuildVectorsFromChunks(
  executor: OrgExecutor,
  orgId: string,
): Promise<VectorRebuildReport> {
  const rows = await executor
    .selectFrom('knowledge_chunks')
    .innerJoin('knowledge_settings', (join) =>
      join
        .onRef('knowledge_settings.org_id', '=', 'knowledge_chunks.org_id')
        .onRef('knowledge_settings.source_id', '=', 'knowledge_chunks.source_id'),
    )
    .select([
      'knowledge_chunks.id',
      'knowledge_chunks.source_id',
      'knowledge_chunks.embedding',
      'knowledge_chunks.embed_model',
      'knowledge_chunks.updated_at',
    ])
    .where('knowledge_chunks.org_id', '=', orgId)
    .where('knowledge_settings.backend', '=', 'vector')
    .execute();
  const inputs: KnowledgeVectorInput[] = [];
  let missing = 0;
  for (const row of rows) {
    const embedding = decodeEmbedding(row.embedding);
    if (embedding === undefined) {
      missing += 1;
      continue;
    }
    inputs.push({
      sourceId: row.source_id,
      chunkId: row.id,
      modelRef: row.embed_model ?? '',
      embedding,
      updatedAt: row.updated_at,
    });
  }
  for (let index = 0; index < inputs.length; index += VECTOR_REBUILD_BATCH) {
    await upsertKnowledgeVectors(
      executor,
      orgId,
      inputs.slice(index, index + VECTOR_REBUILD_BATCH),
    );
  }
  return { rebuilt: inputs.length, missing };
}
