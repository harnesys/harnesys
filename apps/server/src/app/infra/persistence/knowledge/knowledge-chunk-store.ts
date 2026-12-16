import type { KnowledgeReadResult } from 'harnesys';
import { sql } from 'kysely';
import { KnowledgeSourceNotFoundException } from '../../../domain/knowledge/knowledge.error.ts';
import { knowledgeSearchDirPrefix } from '../../../domain/knowledge/knowledge-search-scope.ts';
import { encodeEmbedding } from '../../knowledge/embedding-vec.ts';
import type { OrgExecutor } from '../../knowledge/knowledge-index-settings.ts';
import type { OrgSession } from '../persistence-provider.ts';

export interface KnowledgeChunkInsertInput {
  id: string;
  sourceId: string;
  uri: string;
  title: string;
  text: string;
  embedding: number[] | null;
  embedModel: string | null;
  updatedAt: string;
}

interface KnowledgeVectorInsert {
  orgId: string;
  sourceId: string;
  chunkId: string;
  modelRef: string;
  dim: number;
  embedding: string;
  updatedAt: string;
}

export interface KnowledgeVectorInput {
  readonly sourceId: string;
  readonly chunkId: string;
  readonly modelRef: string;
  readonly embedding: number[];
  readonly updatedAt: string;
}

export async function countChunks(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  dir?: string,
): Promise<number> {
  const dirPrefix = knowledgeSearchDirPrefix(dir);
  if (dirPrefix !== undefined) {
    const row = await sql<{ value: number | string }>`
      SELECT count(*) AS value
      FROM knowledge_chunks
      WHERE org_id = ${orgId}
        AND source_id = ${sourceId}
        AND substr(uri, 1, ${dirPrefix.length}) = ${dirPrefix}
    `.execute(executor);
    return Number(row.rows[0]?.value ?? 0);
  }
  const row = await executor
    .selectFrom('knowledge_chunks')
    .select((expression) => expression.fn.countAll<number>().as('value'))
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .executeTakeFirst();
  return Number(row?.value ?? 0);
}

export async function readChunk(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  id: string,
): Promise<KnowledgeReadResult> {
  const row = await executor
    .selectFrom('knowledge_chunks')
    .select(['id', 'text', 'uri'])
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (!row) {
    throw new KnowledgeSourceNotFoundException('knowledge chunk not found');
  }
  return { id: row.id, text: row.text, ...(row.uri ? { uri: row.uri } : {}) };
}

export async function deleteChunksForUri(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  uri: string,
): Promise<void> {
  await executor
    .deleteFrom('knowledge_chunks')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .where('uri', '=', uri)
    .execute();
}

export async function uriHasEmbeddings(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  sourceId: string,
  uri: string,
): Promise<boolean> {
  if (session.dialect === 'sqlite') {
    const row = await executor
      .selectFrom('knowledge_chunks')
      .select('id')
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .where('uri', '=', uri)
      .where('embedding', 'is not', null)
      .executeTakeFirst();
    return row !== undefined;
  }
  const row = await executor
    .selectFrom('knowledge_vectors')
    .innerJoin('knowledge_chunks', (join) =>
      join
        .onRef('knowledge_chunks.org_id', '=', 'knowledge_vectors.org_id')
        .onRef('knowledge_chunks.id', '=', 'knowledge_vectors.chunk_id'),
    )
    .select('knowledge_vectors.chunk_id')
    .where('knowledge_vectors.org_id', '=', orgId)
    .where('knowledge_vectors.source_id', '=', sourceId)
    .where('knowledge_chunks.uri', '=', uri)
    .executeTakeFirst();
  return row !== undefined;
}

export async function insertChunks(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  rows: KnowledgeChunkInsertInput[],
): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  if (session.dialect === 'sqlite') {
    await executor
      .insertInto('knowledge_chunks')
      .values(
        rows.map((row) => ({
          id: row.id,
          org_id: orgId,
          source_id: row.sourceId,
          uri: row.uri,
          title: row.title,
          text: row.text,
          embedding: row.embedding === null ? null : encodeEmbedding(row.embedding),
          embed_model: row.embedModel,
          updated_at: row.updatedAt,
        })),
      )
      .onConflict((conflict) =>
        conflict.column('id').doUpdateSet({
          uri: sql`excluded.uri`,
          title: sql`excluded.title`,
          text: sql`excluded.text`,
          embedding: sql`excluded.embedding`,
          embed_model: sql`excluded.embed_model`,
          updated_at: sql`excluded.updated_at`,
        }),
      )
      .execute();
    return;
  }
  await executor
    .insertInto('knowledge_chunks')
    .values(
      rows.map((row) => ({
        id: row.id,
        org_id: orgId,
        source_id: row.sourceId,
        uri: row.uri,
        title: row.title,
        text: row.text,
        embedding: null,
        embed_model: row.embedModel,
        updated_at: row.updatedAt,
      })),
    )
    .onConflict((conflict) =>
      conflict.column('id').doUpdateSet({
        uri: sql`excluded.uri`,
        title: sql`excluded.title`,
        text: sql`excluded.text`,
        embed_model: sql`excluded.embed_model`,
        updated_at: sql`excluded.updated_at`,
      }),
    )
    .execute();
  const vectors: KnowledgeVectorInput[] = [];
  for (const row of rows) {
    if (row.embedding === null) {
      continue;
    }
    vectors.push({
      sourceId: row.sourceId,
      chunkId: row.id,
      modelRef: row.embedModel ?? '',
      embedding: row.embedding,
      updatedAt: row.updatedAt,
    });
  }
  await upsertKnowledgeVectors(executor, orgId, vectors);
}

export async function upsertKnowledgeVectors(
  executor: OrgExecutor,
  orgId: string,
  inputs: readonly KnowledgeVectorInput[],
): Promise<void> {
  const vectors: KnowledgeVectorInsert[] = inputs.map((input) => ({
    orgId,
    sourceId: input.sourceId,
    chunkId: input.chunkId,
    modelRef: input.modelRef,
    dim: input.embedding.length,
    embedding: `[${input.embedding.join(',')}]`,
    updatedAt: input.updatedAt,
  }));
  if (vectors.length === 0) {
    return;
  }
  const values = vectors.map(
    (row) =>
      sql`(${row.orgId}, ${row.sourceId}, ${row.chunkId}, ${row.modelRef}, ${row.dim}, ${row.embedding}::public.vector, ${row.updatedAt})`,
  );
  await sql`
    INSERT INTO knowledge_vectors
      (org_id, source_id, chunk_id, model_ref, dim, embedding, updated_at)
    VALUES ${sql.join(values, sql`, `)}
    ON CONFLICT (org_id, chunk_id) DO UPDATE SET
      source_id = EXCLUDED.source_id,
      model_ref = EXCLUDED.model_ref,
      dim = EXCLUDED.dim,
      embedding = EXCLUDED.embedding,
      updated_at = EXCLUDED.updated_at
  `.execute(executor);
}

export async function countStaleChunks(
  executor: OrgExecutor,
  session: OrgSession,
  orgId: string,
  sourceId: string,
  embedRef: string | null,
): Promise<number> {
  if (session.dialect === 'sqlite') {
    const base = executor
      .selectFrom('knowledge_chunks')
      .select((expression) => expression.fn.countAll<number>().as('value'))
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId);
    if (embedRef === null) {
      const row = await base.where('embedding', 'is not', null).executeTakeFirst();
      return Number(row?.value ?? 0);
    }
    const row = await base
      .where((expression) =>
        expression.or([
          expression('embedding', 'is', null),
          expression('embed_model', 'is', null),
          expression('embed_model', '!=', embedRef),
        ]),
      )
      .executeTakeFirst();
    return Number(row?.value ?? 0);
  }
  if (embedRef === null) {
    const row = await sql<{ value: number | string }>`
      SELECT count(DISTINCT chunk_id) AS value
      FROM knowledge_vectors
      WHERE org_id = ${orgId}
        AND source_id = ${sourceId}
    `.execute(executor);
    return Number(row.rows[0]?.value ?? 0);
  }
  const row = await sql<{ value: number | string }>`
    SELECT count(*) AS value
    FROM knowledge_chunks c
    WHERE c.org_id = ${orgId}
      AND c.source_id = ${sourceId}
      AND NOT EXISTS (
        SELECT 1
        FROM knowledge_vectors v
        WHERE v.org_id = c.org_id
          AND v.chunk_id = c.id
          AND v.source_id = c.source_id
          AND v.model_ref = ${embedRef}
      )
  `.execute(executor);
  return Number(row.rows[0]?.value ?? 0);
}

export async function deleteOrphanChunks(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  seenUris: ReadonlySet<string>,
  fileUris: ReadonlySet<string>,
): Promise<void> {
  const chunkUris = await executor
    .selectFrom('knowledge_chunks')
    .select('uri')
    .distinct()
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
  for (const row of chunkUris) {
    const normalized = row.uri.normalize('NFC');
    if (!seenUris.has(normalized) && !fileUris.has(row.uri) && !fileUris.has(normalized)) {
      await deleteChunksForUri(executor, orgId, sourceId, row.uri);
      if (normalized !== row.uri) {
        await deleteChunksForUri(executor, orgId, sourceId, normalized);
      }
    }
  }
}
