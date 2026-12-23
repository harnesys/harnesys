import { DEFAULT_MEMORY_POLICY } from '@harnesys/contracts';
import { type MemoryScopeId, relevanceScore, type SemanticProjectQueryInput } from 'harnesys';
import type { Selectable } from 'kysely';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { cosineSimilarity, decodeEmbedding } from '../../knowledge/embedding-vec.ts';
import { writeExecutorFor } from '../../org-sqlite/org-executor.ts';
import type { MemoryFactsTable } from '../../persistence/schema/org-db.ts';
import { storeEmbedding, storeEmbeddingFailure } from './org-semantic-index.ts';
import { lexicalScore, queryTerms } from './org-semantic-lexical.ts';
import { idOrder } from './org-semantic-rows.ts';

type MemoryFactRow = Selectable<MemoryFactsTable>;

export interface EmbeddingWriteResult {
  embeddingModel: string | null;
  embeddingError: string | null;
}

export interface MemorySearchSelection {
  query: string;
  topK: number;
}

export async function selectForQuery(
  rows: MemoryFactRow[],
  input: SemanticProjectQueryInput,
  nowMs: number,
  embeddings: EmbeddingsPort | undefined,
): Promise<MemoryFactRow[]> {
  const model = await embedModel(embeddings);
  const queryVec = model === undefined ? undefined : await embedQuery(embeddings, input.query);
  const terms = queryTerms(input.query);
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
        score:
          relevanceScore(
            {
              importance: row.importance,
              updatedAt: row.updated_at,
              accessCount: row.access_count,
            },
            nowMs,
            input.halfLifeDays,
          ) *
          (1 + lexicalScore(terms, row.text, row.key)),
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

export async function searchForQuery(
  rows: MemoryFactRow[],
  input: MemorySearchSelection,
  nowMs: number,
  embeddings: EmbeddingsPort | undefined,
): Promise<MemoryFactRow[]> {
  const model = await embedModel(embeddings);
  const queryVec = model === undefined ? undefined : await embedQuery(embeddings, input.query);
  const terms = queryTerms(input.query);
  const scored = rows.map((row) => {
    const matches = model !== undefined && row.embedding_model === model;
    const vec = matches ? decodeEmbedding(row.embedding) : undefined;
    const vector =
      queryVec !== undefined && vec !== undefined ? cosineSimilarity(queryVec, vec) : 0;
    const lexical = lexicalScore(terms, row.text, row.key);
    const relevance = relevanceScore(
      {
        importance: row.importance,
        updatedAt: row.updated_at,
        accessCount: row.access_count,
      },
      nowMs,
      DEFAULT_MEMORY_POLICY.decayHalfLifeDays,
    );
    return { row, score: vector + lexical * 1.5 + Math.log1p(relevance) * 0.01 };
  });
  scored.sort((a, b) => b.score - a.score || idOrder(a.row.id, b.row.id));
  return scored.slice(0, input.topK).map((entry) => entry.row);
}

export type PreparedEmbedding =
  | { readonly kind: 'none' }
  | { readonly kind: 'vector'; readonly vector: number[]; readonly model: string }
  | { readonly kind: 'error'; readonly error: unknown };

export async function prepareEmbedding(
  embeddings: EmbeddingsPort | undefined,
  text: string,
): Promise<PreparedEmbedding> {
  const model = await embedModel(embeddings);
  if (model === undefined || embeddings === undefined) {
    return { kind: 'none' };
  }
  try {
    const [vector] = await embeddings.embed([text]);
    if (vector === undefined) {
      return { kind: 'error', error: new Error('no embedding returned') };
    }
    return { kind: 'vector', vector, model };
  } catch (error) {
    return { kind: 'error', error };
  }
}

export async function applyEmbedding(
  scopeId: MemoryScopeId,
  id: string,
  prepared: PreparedEmbedding,
): Promise<EmbeddingWriteResult> {
  if (prepared.kind === 'none') {
    return { embeddingModel: null, embeddingError: null };
  }
  const writer = () => writeExecutorFor(scopeId.orgId);
  if (prepared.kind === 'error') {
    return {
      embeddingModel: null,
      embeddingError: await storeEmbeddingFailure(writer(), scopeId, id, prepared.error),
    };
  }
  try {
    await storeEmbedding(writer(), scopeId, id, prepared.vector, prepared.model);
    return { embeddingModel: prepared.model, embeddingError: null };
  } catch (error) {
    return {
      embeddingModel: null,
      embeddingError: await storeEmbeddingFailure(writer(), scopeId, id, error),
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
