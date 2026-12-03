import { type MemoryScopeId, relevanceScore, type SemanticProjectQueryInput } from 'harnesys';
import type { Selectable } from 'kysely';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { cosineSimilarity, decodeEmbedding } from '../../knowledge/embedding-vec.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import type { OrgSession } from '../../persistence/persistence-provider.ts';
import type { MemoryFactsTable } from '../../persistence/schema/org-db.ts';
import { storeEmbedding, storeEmbeddingFailure } from './org-semantic-index.ts';
import { idOrder } from './org-semantic-rows.ts';

type MemoryFactRow = Selectable<MemoryFactsTable>;

export interface EmbeddingWriteResult {
  embeddingModel: string | null;
  embeddingError: string | null;
}

export async function selectForQuery(
  rows: MemoryFactRow[],
  input: SemanticProjectQueryInput,
  nowMs: number,
  embeddings: EmbeddingsPort | undefined,
): Promise<MemoryFactRow[]> {
  const model = await embedModel(embeddings);
  const queryVec = model === undefined ? undefined : await embedQuery(embeddings, input.query);
  const vectorScored: Array<{ row: MemoryFactRow; score: number }> = [];
  const hot: MemoryFactRow[] = [];
  for (const row of rows) {
    const matches = model !== undefined && row.embedding_model === model;
    const vec = matches ? decodeEmbedding(row.embedding) : undefined;
    if (queryVec !== undefined && vec !== undefined) {
      vectorScored.push({ row, score: cosineSimilarity(queryVec, vec) });
    } else {
      hot.push(row);
    }
  }
  vectorScored.sort((a, b) => b.score - a.score || idOrder(a.row.id, b.row.id));
  const selected = vectorScored.slice(0, input.topK).map((entry) => entry.row);
  if (selected.length < input.topK) {
    const hotRanked = hot
      .map((row) => ({
        row,
        score: relevanceScore(
          {
            importance: row.importance,
            updatedAt: row.updated_at,
            accessCount: row.access_count,
          },
          nowMs,
          input.halfLifeDays,
        ),
      }))
      .sort((a, b) => b.score - a.score || idOrder(a.row.id, b.row.id));
    for (const entry of hotRanked) {
      if (selected.length >= input.topK) {
        break;
      }
      selected.push(entry.row);
    }
  }
  return selected;
}

export async function writeEmbedding(
  scopeId: MemoryScopeId,
  session: OrgSession,
  embeddings: EmbeddingsPort | undefined,
  id: string,
  text: string,
): Promise<EmbeddingWriteResult> {
  const model = await embedModel(embeddings);
  if (model === undefined || embeddings === undefined) {
    return { embeddingModel: null, embeddingError: null };
  }
  try {
    const [vec] = await embeddings.embed([text]);
    const writer = () => writeExecutorFor(scopeId.orgId, session);
    if (vec === undefined) {
      return {
        embeddingModel: null,
        embeddingError: await storeEmbeddingFailure(
          writer(),
          scopeId,
          id,
          new Error('no embedding returned'),
        ),
      };
    }
    await storeEmbedding(writer(), scopeId, id, vec, model);
    return { embeddingModel: model, embeddingError: null };
  } catch (error) {
    return {
      embeddingModel: null,
      embeddingError: await storeEmbeddingFailure(
        writeExecutorFor(scopeId.orgId, session),
        scopeId,
        id,
        error,
      ),
    };
  }
}

async function embedModel(embeddings: EmbeddingsPort | undefined): Promise<string | undefined> {
  if (embeddings === undefined) {
    return undefined;
  }
  return (await embeddings.available()) ? (await embeddings.resolvedModel?.())?.model : undefined;
}

async function embedQuery(
  embeddings: EmbeddingsPort | undefined,
  query: string,
): Promise<number[] | undefined> {
  try {
    return (await embeddings?.embed([query]))?.[0];
  } catch {
    return undefined;
  }
}
