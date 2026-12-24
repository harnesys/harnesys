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
  minScore?: number;
  topRatio?: number;
  decayHalfLifeDays?: number;
  lexicalWeight?: number;
  relevanceWeight?: number;
}

export interface ScoredMemoryRow {
  row: MemoryFactRow;
  score: number;
  similarity?: number;
}

function passesThreshold(
  similarity: number,
  minScore: number,
  topRatio: number,
  maxSimilarity: number,
): boolean {
  if (minScore > 0 && similarity < minScore) {
    return false;
  }
  if (topRatio > 0 && similarity < topRatio * maxSimilarity) {
    return false;
  }
  return true;
}

function maxSimilarityOf(entries: Array<{ similarity: number }>): number {
  let max = -Infinity;
  for (const entry of entries) {
    if (entry.similarity > max) {
      max = entry.similarity;
    }
  }
  return max;
}

interface VectorEntry {
  row: MemoryFactRow;
  similarity: number;
}

function splitByVector(
  rows: MemoryFactRow[],
  model: string | undefined,
  queryVec: number[] | undefined,
): { vectorScored: VectorEntry[]; hot: MemoryFactRow[] } {
  const vectorScored: VectorEntry[] = [];
  const hot: MemoryFactRow[] = [];
  for (const row of rows) {
    const matches = model !== undefined && row.embedding_model === model;
    const vec = matches ? decodeEmbedding(row.embedding) : undefined;
    if (queryVec !== undefined && vec !== undefined) {
      vectorScored.push({ row, similarity: cosineSimilarity(queryVec, vec) });
    } else {
      hot.push(row);
    }
  }
  return { vectorScored, hot };
}

function filterByThresholds(
  entries: VectorEntry[],
  minScore: number,
  topRatio: number,
): VectorEntry[] {
  const maxSimilarity = maxSimilarityOf(entries);
  return entries.filter((entry) =>
    passesThreshold(entry.similarity, minScore, topRatio, maxSimilarity),
  );
}

function rankHot(
  hot: MemoryFactRow[],
  terms: string[],
  nowMs: number,
  halfLifeDays: number,
): ScoredMemoryRow[] {
  return hot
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
          halfLifeDays,
        ) *
        (1 + lexicalScore(terms, row.text, row.key)),
    }))
    .sort((a, b) => b.score - a.score || idOrder(a.row.id, b.row.id));
}

export async function selectForQuery(
  rows: MemoryFactRow[],
  input: SemanticProjectQueryInput,
  nowMs: number,
  embeddings: EmbeddingsPort | undefined,
): Promise<ScoredMemoryRow[]> {
  const model = await embedModel(embeddings);
  const queryVec = model === undefined ? undefined : await embedQuery(embeddings, input.query);
  const terms = queryTerms(input.query);
  const minScore = input.minScore ?? 0;
  const topRatio = input.topRatio ?? 0;
  const { vectorScored, hot } = splitByVector(rows, model, queryVec);
  const filtered = filterByThresholds(vectorScored, minScore, topRatio);
  filtered.sort((a, b) => b.similarity - a.similarity || idOrder(a.row.id, b.row.id));
  const selected: ScoredMemoryRow[] = filtered.slice(0, input.topK).map((entry) => ({
    row: entry.row,
    score: entry.similarity,
    similarity: entry.similarity,
  }));
  const backfillHot = input.backfillHot ?? true;
  const hotAllowed = backfillHot && minScore === 0 && topRatio === 0;
  if (!hotAllowed || selected.length >= input.topK) {
    return selected;
  }
  for (const entry of rankHot(hot, terms, nowMs, input.halfLifeDays)) {
    if (selected.length >= input.topK) {
      break;
    }
    selected.push({ row: entry.row, score: entry.score });
  }
  return selected;
}

export async function searchForQuery(
  rows: MemoryFactRow[],
  input: MemorySearchSelection,
  nowMs: number,
  embeddings: EmbeddingsPort | undefined,
): Promise<ScoredMemoryRow[]> {
  const model = await embedModel(embeddings);
  const queryVec = model === undefined ? undefined : await embedQuery(embeddings, input.query);
  const terms = queryTerms(input.query);
  const minScore = input.minScore ?? 0;
  const topRatio = input.topRatio ?? 0;
  const scored: Array<ScoredMemoryRow & { similarity?: number }> = rows.map((row) => {
    const matches = model !== undefined && row.embedding_model === model;
    const vec = matches ? decodeEmbedding(row.embedding) : undefined;
    const similarity =
      queryVec !== undefined && vec !== undefined ? cosineSimilarity(queryVec, vec) : undefined;
    const vector = similarity ?? 0;
    const lexical = lexicalScore(terms, row.text, row.key);
    const relevance = relevanceScore(
      {
        importance: row.importance,
        updatedAt: row.updated_at,
        accessCount: row.access_count,
      },
      nowMs,
      input.decayHalfLifeDays ?? DEFAULT_MEMORY_POLICY.decayHalfLifeDays,
    );
    const lexicalWeight = input.lexicalWeight ?? DEFAULT_MEMORY_POLICY.searchLexicalWeight;
    const relevanceWeight = input.relevanceWeight ?? DEFAULT_MEMORY_POLICY.searchRelevanceWeight;
    return {
      row,
      score: vector + lexical * lexicalWeight + Math.log1p(relevance) * relevanceWeight,
      ...(similarity === undefined ? {} : { similarity }),
    };
  });
  const withSimilarity = scored.flatMap((entry) =>
    entry.similarity === undefined ? [] : [{ similarity: entry.similarity }],
  );
  const maxSimilarity = maxSimilarityOf(withSimilarity);
  const filtered = scored.filter((entry) => {
    if (entry.similarity === undefined) {
      return minScore === 0 && topRatio === 0;
    }
    return passesThreshold(entry.similarity, minScore, topRatio, maxSimilarity);
  });
  filtered.sort((a, b) => b.score - a.score || idOrder(a.row.id, b.row.id));
  return filtered.slice(0, input.topK);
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
