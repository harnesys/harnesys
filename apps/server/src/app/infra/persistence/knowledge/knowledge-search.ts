import type { KnowledgeHit } from 'harnesys';
import { sql } from 'kysely';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { KnowledgeValidationException } from '../../../domain/knowledge/knowledge.error.ts';
import {
  knowledgeSearchDirPrefix,
  uriUnderKnowledgeDir,
} from '../../../domain/knowledge/knowledge-search-scope.ts';
import { cosineSimilarity, decodeEmbedding } from '../../knowledge/embedding-vec.ts';
import { buildFtsMatchQuery } from '../../knowledge/fts-query.ts';
import { embedRefOf } from '../../knowledge/knowledge-embeddings.ts';
import type { OrgExecutor } from '../../knowledge/knowledge-index-settings.ts';
import type { OrgSession } from '../persistence-provider.ts';
import { countChunks } from './knowledge-chunk-store.ts';

interface KnowledgeFtsRow {
  id: string;
  title: string | null;
  text: string;
  uri: string;
  rank: number;
}

export interface SearchKnowledgeFtsInput {
  executor: OrgExecutor;
  session: OrgSession;
  orgId: string;
  sourceId: string;
  query: string;
  limit: number;
  dir?: string;
}

export async function searchKnowledgeFts(input: SearchKnowledgeFtsInput): Promise<KnowledgeHit[]> {
  const match = buildFtsMatchQuery(input.query);
  if (!match) {
    return [];
  }
  if (input.session.dialect === 'sqlite') {
    return searchSqliteFts(input, match);
  }
  return searchPostgresFts(input, match);
}

async function searchSqliteFts(
  input: SearchKnowledgeFtsInput,
  match: string,
): Promise<KnowledgeHit[]> {
  const { executor, orgId, sourceId, limit } = input;
  const dirPrefix = knowledgeSearchDirPrefix(input.dir);
  const result = await sql<KnowledgeFtsRow>`
    SELECT c.id AS id, c.title AS title, c.text AS text, c.uri AS uri,
           bm25(knowledge_chunks_fts) AS rank
    FROM knowledge_chunks_fts
    JOIN knowledge_chunks c ON c.rowid = knowledge_chunks_fts.rowid
    WHERE knowledge_chunks_fts MATCH ${match}
      AND c.org_id = ${orgId}
      AND c.source_id = ${sourceId}
      ${dirPrefix === undefined ? sql`` : sql`AND substr(c.uri, 1, ${dirPrefix.length}) = ${dirPrefix}`}
    ORDER BY rank, c.id
    LIMIT ${limit}
  `.execute(executor);
  return result.rows.map((row) => ({
    id: row.id,
    text: row.text,
    ...(row.title ? { title: row.title } : {}),
    ...(row.uri ? { uri: row.uri } : {}),
    score: typeof row.rank === 'number' ? -row.rank : undefined,
  }));
}

async function searchPostgresFts(
  input: SearchKnowledgeFtsInput,
  match: string,
): Promise<KnowledgeHit[]> {
  const { executor, orgId, sourceId, limit } = input;
  const dirPrefix = knowledgeSearchDirPrefix(input.dir);
  const result = await sql<KnowledgeFtsRow>`
    SELECT c.id AS id, c.title AS title, c.text AS text, c.uri AS uri,
           ts_rank_cd(c.search_vector, websearch_to_tsquery('simple', ${match})) AS rank
    FROM knowledge_chunks c
    WHERE c.org_id = ${orgId}
      AND c.source_id = ${sourceId}
      AND c.search_vector @@ websearch_to_tsquery('simple', ${match})
      ${dirPrefix === undefined ? sql`` : sql`AND substr(c.uri, 1, ${dirPrefix.length}) = ${dirPrefix}`}
    ORDER BY rank DESC, c.id
    LIMIT ${limit}
  `.execute(executor);
  return result.rows.map((row) => ({
    id: row.id,
    text: row.text,
    ...(row.title ? { title: row.title } : {}),
    ...(row.uri ? { uri: row.uri } : {}),
    score: typeof row.rank === 'number' ? row.rank : undefined,
  }));
}

export interface KnowledgeQueryVector {
  readonly embedding: number[];
  readonly embedRef: string | null;
}

export async function knowledgeQueryVectorOf(
  embeddings: EmbeddingsPort | undefined,
  query: string,
): Promise<KnowledgeQueryVector | undefined> {
  if (embeddings === undefined || !(await embeddings.available())) {
    throw new KnowledgeValidationException(
      'knowledge vector search needs an embeddings model; use backend "fts" or configure embed model',
    );
  }
  const [embedding] = await embeddings.embed([query]);
  if (embedding === undefined) {
    return undefined;
  }
  return { embedding, embedRef: embedRefOf(embeddings) };
}

export interface SearchKnowledgeVectorInput {
  executor: OrgExecutor;
  session: OrgSession;
  orgId: string;
  sourceId: string;
  limit: number;
  dir?: string;
  queryVector: KnowledgeQueryVector;
}

export async function searchKnowledgeVector(
  input: SearchKnowledgeVectorInput,
): Promise<KnowledgeHit[]> {
  if (input.session.dialect === 'sqlite') {
    return searchSqliteVector(input);
  }
  return searchPostgresVector(input);
}

async function searchSqliteVector(input: SearchKnowledgeVectorInput): Promise<KnowledgeHit[]> {
  const { executor, orgId, sourceId, limit, queryVector } = input;
  const rows = await executor
    .selectFrom('knowledge_chunks')
    .select(['id', 'title', 'text', 'uri', 'embedding', 'embed_model'])
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
  const scored: KnowledgeHit[] = [];
  let foreignChunks = 0;
  let missingChunks = 0;
  for (const row of rows) {
    if (!uriUnderKnowledgeDir(row.uri, input.dir)) {
      continue;
    }
    const vec = decodeEmbedding(row.embedding);
    if (!vec) {
      missingChunks += 1;
      continue;
    }
    if (queryVector.embedRef === null || row.embed_model !== queryVector.embedRef) {
      foreignChunks += 1;
      continue;
    }
    scored.push({
      id: row.id,
      text: row.text,
      ...(row.title ? { title: row.title } : {}),
      ...(row.uri ? { uri: row.uri } : {}),
      score: cosineSimilarity(queryVector.embedding, vec),
    });
  }
  assertVectorMatches(scored.length > 0, foreignChunks, missingChunks);
  scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return scored.slice(0, limit);
}

function assertVectorMatches(hasHits: boolean, foreignChunks: number, missingChunks: number): void {
  if (hasHits) {
    return;
  }
  if (foreignChunks > 0) {
    throw foreignEmbedModel(foreignChunks);
  }
  if (missingChunks > 0) {
    throw missingEmbeddings(missingChunks);
  }
}

interface PostgresVectorRow {
  id: string;
  title: string | null;
  text: string;
  uri: string;
  score: number;
}

async function searchPostgresVector(input: SearchKnowledgeVectorInput): Promise<KnowledgeHit[]> {
  const { executor, orgId, sourceId, limit, queryVector } = input;
  const dim = queryVector.embedding.length;
  const vector = vectorLiteral(queryVector.embedding);
  const dirPrefix = knowledgeSearchDirPrefix(input.dir);
  if (queryVector.embedRef === null) {
    const foreign = await countForeignVectors({
      executor,
      orgId,
      sourceId,
      embedRef: null,
      dim,
      dirPrefix,
    });
    if (foreign > 0) {
      throw foreignEmbedModel(foreign);
    }
    const chunks = await countChunks(executor, orgId, sourceId, input.dir);
    if (chunks > 0) {
      throw missingEmbeddings(chunks);
    }
    return [];
  }
  const result = await sql<PostgresVectorRow>`
    SELECT c.id AS id, c.title AS title, c.text AS text, c.uri AS uri,
           1 - (v.embedding <=> ${vector}::public.vector) AS score
    FROM knowledge_vectors v
    JOIN knowledge_chunks c ON c.org_id = v.org_id AND c.id = v.chunk_id
    WHERE v.org_id = ${orgId}
      AND v.source_id = ${sourceId}
      AND v.model_ref = ${queryVector.embedRef}
      AND v.dim = ${dim}
      ${dirPrefix === undefined ? sql`` : sql`AND substr(c.uri, 1, ${dirPrefix.length}) = ${dirPrefix}`}
    ORDER BY v.embedding <=> ${vector}::public.vector ASC, c.id
    LIMIT ${limit}
  `.execute(executor);
  if (result.rows.length === 0) {
    const foreign = await countForeignVectors({
      executor,
      orgId,
      sourceId,
      embedRef: queryVector.embedRef,
      dim,
      dirPrefix,
    });
    if (foreign > 0) {
      throw foreignEmbedModel(foreign);
    }
    const chunks = await countChunks(executor, orgId, sourceId, input.dir);
    if (chunks > 0) {
      throw missingEmbeddings(chunks);
    }
  }
  return result.rows.map((row) => ({
    id: row.id,
    text: row.text,
    ...(row.title ? { title: row.title } : {}),
    ...(row.uri ? { uri: row.uri } : {}),
    score: row.score,
  }));
}

interface ForeignVectorCountInput {
  executor: OrgExecutor;
  orgId: string;
  sourceId: string;
  embedRef: string | null;
  dim: number;
  dirPrefix: string | undefined;
}

async function countForeignVectors(input: ForeignVectorCountInput): Promise<number> {
  const { executor, orgId, sourceId, embedRef, dim, dirPrefix } = input;
  const result = await sql<{ value: number | string }>`
    SELECT count(*) AS value
    FROM knowledge_vectors v
    JOIN knowledge_chunks c ON c.org_id = v.org_id AND c.id = v.chunk_id
    WHERE v.org_id = ${orgId}
      AND v.source_id = ${sourceId}
      ${dirPrefix === undefined ? sql`` : sql`AND substr(c.uri, 1, ${dirPrefix.length}) = ${dirPrefix}`}
      AND (${embedRef === null ? sql`true` : sql`v.model_ref <> ${embedRef}`} OR v.dim <> ${dim})
  `.execute(executor);
  return Number(result.rows[0]?.value ?? 0);
}

function foreignEmbedModel(count: number): KnowledgeValidationException {
  return new KnowledgeValidationException(
    `knowledge index was built with a different embed model (${count} chunks); run Reindex all for this source or switch backend to "fts"`,
  );
}

function missingEmbeddings(count: number): KnowledgeValidationException {
  return new KnowledgeValidationException(
    `knowledge index has no vectors for ${count} chunks (a restore or incomplete indexing may have dropped them); run Reindex all for this source or switch backend to "fts"`,
  );
}

function vectorLiteral(values: number[]): string {
  return `[${values.join(',')}]`;
}
