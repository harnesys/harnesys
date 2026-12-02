import { eq } from 'drizzle-orm';
import type { KnowledgeHit } from 'harnesys';
import type { EmbeddingsPort } from '../../domain/knowledge/embeddings.ts';
import { KnowledgeValidationException } from '../../domain/knowledge/knowledge.error.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { knowledgeChunksTable } from '../org-sqlite/schema/index.ts';
import { cosineSimilarity, decodeEmbedding } from './embedding-vec.ts';
import { buildFtsMatchQuery } from './fts-query.ts';
import { embedRefOf } from './knowledge-embeddings.ts';
import { sqliteClient } from './sqlite-client.ts';

interface KnowledgeFtsRow {
  id: string;
  title: string | null;
  text: string;
  uri: string;
  rank: number;
}
export function searchKnowledgeFts(
  db: OrgSqliteDb,
  sourceId: string,
  query: string,
  limit: number,
): KnowledgeHit[] {
  const match = buildFtsMatchQuery(query);
  if (!match) {
    return [];
  }
  const sqlite = sqliteClient(db);
  const rows = sqlite
    .query(`SELECT c.id AS id, c.title AS title, c.text AS text, c.uri AS uri,
              bm25(knowledge_chunks_fts) AS rank
       FROM knowledge_chunks_fts
       JOIN knowledge_chunks c ON c.rowid = knowledge_chunks_fts.rowid
       WHERE knowledge_chunks_fts MATCH ? AND c.source_id = ?
       ORDER BY rank
       LIMIT ?`)
    .all(match, sourceId, limit) as KnowledgeFtsRow[];
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    ...(row.title ? { title: row.title } : {}),
    ...(row.uri ? { uri: row.uri } : {}),
    score: typeof row.rank === 'number' ? -row.rank : undefined,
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
  db: OrgSqliteDb;
  sourceId: string;
  limit: number;
  queryVector: KnowledgeQueryVector;
}
export function searchKnowledgeVector(input: SearchKnowledgeVectorInput): KnowledgeHit[] {
  const { db, sourceId, limit, queryVector } = input;
  const queryVec = queryVector.embedding;
  const embedRef = queryVector.embedRef;
  const rows = db
    .select()
    .from(knowledgeChunksTable)
    .where(eq(knowledgeChunksTable.sourceId, sourceId))
    .all();
  const scored: KnowledgeHit[] = [];
  let foreignChunks = 0;
  for (const row of rows) {
    const vec = decodeEmbedding(row.embedding as Buffer | null);
    if (!vec) {
      continue;
    }
    if (embedRef === null || row.embedModel !== embedRef) {
      foreignChunks += 1;
      continue;
    }
    scored.push({
      id: row.id,
      text: row.text,
      ...(row.title ? { title: row.title } : {}),
      ...(row.uri ? { uri: row.uri } : {}),
      score: cosineSimilarity(queryVec, vec),
    });
  }
  if (scored.length === 0 && foreignChunks > 0) {
    throw new KnowledgeValidationException(
      `knowledge index was built with a different embed model (${foreignChunks} chunks); run Reindex all for this source or switch backend to "fts"`,
    );
  }
  scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return scored.slice(0, limit);
}
