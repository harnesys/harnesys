import type { KnowledgeFileStatus, KnowledgeFilesByStatus } from '@harnesys/studio-shared';
import { deleteChunksForUri } from '../persistence/knowledge/knowledge-chunk-store.ts';
import type { OrgExecutor } from './knowledge-index-settings.ts';
import type { KnowledgeFileRecord, UpsertKnowledgeFileInput } from './knowledge-index-types.ts';
import { truncateMilliseconds } from './knowledge-mtime.ts';

export async function listFiles(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  status?: KnowledgeFileStatus,
): Promise<KnowledgeFileRecord[]> {
  const base = executor
    .selectFrom('knowledge_files')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .orderBy('uri', 'asc');
  const query = status === undefined ? base : base.where('status', '=', status);
  const rows = await query.execute();
  return rows.map(toFile);
}

export async function countFilesByStatus(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<KnowledgeFilesByStatus> {
  const rows = await executor
    .selectFrom('knowledge_files')
    .select(['status'])
    .select((expression) => expression.fn.countAll<number>().as('value'))
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .groupBy('status')
    .execute();
  const out: KnowledgeFilesByStatus = { pending: 0, indexed: 0, skipped: 0, error: 0 };
  for (const row of rows) {
    if (
      row.status === 'pending' ||
      row.status === 'indexed' ||
      row.status === 'skipped' ||
      row.status === 'error'
    ) {
      out[row.status] = Number(row.value);
    }
  }
  return out;
}

export async function getFile(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  uri: string,
): Promise<KnowledgeFileRecord | undefined> {
  const row = await executor
    .selectFrom('knowledge_files')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .where('uri', '=', uri)
    .executeTakeFirst();
  return row ? toFile(row) : undefined;
}

export async function upsertFile(
  executor: OrgExecutor,
  orgId: string,
  input: UpsertKnowledgeFileInput,
): Promise<void> {
  const mtimeMs =
    input.mtimeMs === undefined || input.mtimeMs === null
      ? null
      : truncateMilliseconds(input.mtimeMs);
  await executor
    .insertInto('knowledge_files')
    .values({
      org_id: orgId,
      source_id: input.sourceId,
      uri: input.uri,
      status: input.status,
      skip_reason: input.skipReason ?? null,
      mtime_ms: mtimeMs,
      size_bytes: input.sizeBytes ?? null,
      content_hash: input.contentHash ?? null,
      chunk_count: input.chunkCount ?? 0,
      last_error: input.lastError ?? null,
      updated_at: input.updatedAt,
    })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'source_id', 'uri']).doUpdateSet({
        status: input.status,
        skip_reason: input.skipReason ?? null,
        mtime_ms: mtimeMs,
        size_bytes: input.sizeBytes ?? null,
        content_hash: input.contentHash ?? null,
        chunk_count: input.chunkCount ?? 0,
        last_error: input.lastError ?? null,
        updated_at: input.updatedAt,
      }),
    )
    .execute();
}

export async function listFileUris(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<string[]> {
  const rows = await executor
    .selectFrom('knowledge_files')
    .select('uri')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
  return rows.map((row) => row.uri);
}

export async function deleteFileAndChunks(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  uri: string,
): Promise<void> {
  const variants = new Set([uri, uri.normalize('NFC'), uri.normalize('NFD')]);
  for (const variant of variants) {
    await deleteChunksForUri(executor, orgId, sourceId, variant);
    await executor
      .deleteFrom('knowledge_files')
      .where('org_id', '=', orgId)
      .where('source_id', '=', sourceId)
      .where('uri', '=', variant)
      .execute();
  }
}

export async function deleteUriPrefix(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  prefix: string,
): Promise<void> {
  for (const uri of await listFileUris(executor, orgId, sourceId)) {
    if (uri === prefix || uri.startsWith(`${prefix}/`)) {
      await deleteFileAndChunks(executor, orgId, sourceId, uri);
    }
  }
}

export async function deleteMissingFiles(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  seenUris: ReadonlySet<string>,
): Promise<void> {
  for (const uri of await listFileUris(executor, orgId, sourceId)) {
    if (!seenUris.has(uri)) {
      await deleteFileAndChunks(executor, orgId, sourceId, uri);
    }
  }
}

function toFile(row: {
  source_id: string;
  uri: string;
  status: string;
  skip_reason: string | null;
  mtime_ms: number | null;
  size_bytes: number | null;
  content_hash: string | null;
  chunk_count: number;
  last_error: string | null;
  updated_at: string;
}): KnowledgeFileRecord {
  return {
    sourceId: row.source_id,
    uri: row.uri,
    status: fileStatusOf(row.status),
    skipReason: row.skip_reason,
    mtimeMs: row.mtime_ms,
    sizeBytes: row.size_bytes,
    contentHash: row.content_hash,
    chunkCount: row.chunk_count,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  };
}

function fileStatusOf(value: string): KnowledgeFileStatus {
  if (value === 'indexed' || value === 'skipped' || value === 'error') {
    return value;
  }
  return 'pending';
}
