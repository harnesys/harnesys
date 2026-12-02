import type { MemoryRecord, MemoryScopeId } from 'harnesys';
import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import { EMBEDDING_ERROR_PREVIEW_CHARS, MEMORY_EMBED_BATCH_SIZE } from '../../../../const.ts';
import type {
  MemoryIndexStats,
  MemoryReindexProgress,
  MemoryReindexResult,
} from '../../../domain/agent/agent-memory.port.ts';
import type { EmbeddingsPort } from '../../../domain/knowledge/embeddings.ts';
import { encodeEmbedding } from '../../knowledge/embedding-vec.ts';
import type { OrgSession } from '../../persistence/persistence-provider.ts';
import type { OrgDB } from '../../persistence/schema/org-db.ts';
import { toMemoryRecord } from './org-semantic-rows.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function storeEmbedding(
  executor: OrgExecutor,
  id: string,
  vec: number[],
  model: string,
): Promise<void> {
  await executor
    .updateTable('memory_facts')
    .set({ embedding: encodeEmbedding(vec), embedding_model: model, embed_error: null })
    .where('id', '=', id)
    .execute();
}

export async function storeEmbeddingFailure(
  executor: OrgExecutor,
  id: string,
  error: unknown,
): Promise<string> {
  const message = error instanceof Error && error.message ? error.message : 'embedding failed';
  const preview = message.slice(0, EMBEDDING_ERROR_PREVIEW_CHARS);
  await executor
    .updateTable('memory_facts')
    .set({ embedding: null, embedding_model: null, embed_error: preview })
    .where('id', '=', id)
    .execute();
  return preview;
}

export async function indexStatsOf(
  executor: OrgExecutor,
  model: string | undefined,
  orgId: string,
  agentName?: string,
): Promise<MemoryIndexStats> {
  const query = executor
    .selectFrom('memory_facts')
    .select([
      'embedding_model',
      'embed_error',
      sql<number | string>`case when embedding is null then 0 else 1 end`.as('has_embedding'),
    ])
    .where('org_id', '=', orgId)
    .where('superseded_by', 'is', null);
  const rows = await (agentName === undefined
    ? query
    : query.where('agent_name', '=', agentName)
  ).execute();
  let current = 0;
  let stale = 0;
  let missing = 0;
  let failed = 0;
  for (const row of rows) {
    if (Number(row.has_embedding) === 0) {
      missing += 1;
      if (row.embed_error !== null) {
        failed += 1;
      }
    } else if (model === undefined || row.embedding_model !== model) {
      stale += 1;
    } else {
      current += 1;
    }
  }
  return { model: model ?? null, total: rows.length, current, stale, missing, failed };
}

export interface MemoryReindexAllInput {
  session: OrgSession;
  embeddings: EmbeddingsPort | undefined;
  model: string;
  orgId: string;
  agentName: string;
  onProgress?: (progress: MemoryReindexProgress) => void;
}

export async function reindexAllFacts(input: MemoryReindexAllInput): Promise<MemoryReindexResult> {
  const { session, embeddings, model, orgId, agentName, onProgress } = input;
  if (embeddings === undefined) {
    return { model, reindexed: 0, failed: 0 };
  }
  const rows = await session.kysely
    .selectFrom('memory_facts')
    .select(['id', 'text'])
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .where('superseded_by', 'is', null)
    .where((eb) =>
      eb.or([
        eb('embedding', 'is', null),
        eb('embedding_model', 'is', null),
        eb('embedding_model', '!=', model),
      ]),
    )
    .execute();
  let reindexed = 0;
  let failed = 0;
  onProgress?.({ model, total: rows.length, done: 0, failed: 0 });
  for (let i = 0; i < rows.length; i += MEMORY_EMBED_BATCH_SIZE) {
    const batch = rows.slice(i, i + MEMORY_EMBED_BATCH_SIZE);
    const counts = await reindexBatch(session, embeddings, model, batch);
    reindexed += counts.reindexed;
    failed += counts.failed;
    onProgress?.({ model, total: rows.length, done: reindexed, failed });
  }
  return { model, reindexed, failed };
}

interface ReindexCounts {
  reindexed: number;
  failed: number;
}

async function reindexBatch(
  session: OrgSession,
  embeddings: EmbeddingsPort,
  model: string,
  batch: Array<{ id: string; text: string }>,
): Promise<ReindexCounts> {
  try {
    const vectors = await embeddings.embed(batch.map((row) => row.text));
    let reindexed = 0;
    let failed = 0;
    for (const [index, row] of batch.entries()) {
      if (await writeVector(session, model, row, vectors[index])) {
        reindexed += 1;
      } else {
        failed += 1;
      }
    }
    return { reindexed, failed };
  } catch {
    return reindexOneByOne(session, embeddings, model, batch);
  }
}

async function reindexOneByOne(
  session: OrgSession,
  embeddings: EmbeddingsPort,
  model: string,
  batch: Array<{ id: string; text: string }>,
): Promise<ReindexCounts> {
  let reindexed = 0;
  let failed = 0;
  for (const row of batch) {
    try {
      const [vec] = await embeddings.embed([row.text]);
      if (await writeVector(session, model, row, vec)) {
        reindexed += 1;
      } else {
        failed += 1;
      }
    } catch (error) {
      failed += 1;
      await storeEmbeddingFailure(session.kysely, row.id, error);
    }
  }
  return { reindexed, failed };
}

async function writeVector(
  session: OrgSession,
  model: string,
  row: { id: string },
  vec: number[] | undefined,
): Promise<boolean> {
  if (vec === undefined) {
    await storeEmbeddingFailure(session.kysely, row.id, new Error('no embedding returned'));
    return false;
  }
  await storeEmbedding(session.kysely, row.id, vec, model);
  return true;
}

export async function reindexFact(input: {
  session: OrgSession;
  embeddings: EmbeddingsPort | undefined;
  model: string;
  scopeId: MemoryScopeId;
  id: string;
}): Promise<MemoryRecord | null> {
  const { session, embeddings, model, scopeId, id } = input;
  const row = await session.kysely
    .selectFrom('memory_facts')
    .selectAll()
    .where('id', '=', id)
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .executeTakeFirst();
  if (!row) {
    return null;
  }
  if (embeddings === undefined) {
    return toMemoryRecord(row);
  }
  const [vec] = await embeddings.embed([row.text]);
  if (vec === undefined) {
    await storeEmbeddingFailure(session.kysely, row.id, new Error('no embedding returned'));
    return toMemoryRecord({
      ...row,
      embedding: null,
      embedding_model: null,
      embed_error: 'no embedding returned',
    });
  }
  await storeEmbedding(session.kysely, row.id, vec, model);
  return toMemoryRecord({
    ...row,
    embedding: encodeEmbedding(vec),
    embedding_model: model,
    embed_error: null,
  });
}
