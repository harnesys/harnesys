import type { KnowledgeRootRecord } from '@harnesys/studio-shared';
import type { KnowledgeReadResult } from 'harnesys';
import { KnowledgeSourceNotFoundException } from '../../domain/knowledge/knowledge.error.ts';
import type { UpsertKnowledgeRootInput } from '../../domain/knowledge/knowledge-store.port.ts';
import type { OrgExecutor } from './knowledge-index-settings.ts';

export async function listKnowledgeRoots(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<KnowledgeRootRecord[]> {
  const rows = await executor
    .selectFrom('knowledge_roots')
    .select(['source_id', 'path', 'enabled'])
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .orderBy('path', 'asc')
    .execute();
  return rows.map((row) => ({
    sourceId: row.source_id,
    path: row.path,
    enabled: Boolean(row.enabled),
  }));
}

export async function upsertKnowledgeRoot(
  executor: OrgExecutor,
  input: UpsertKnowledgeRootInput,
): Promise<KnowledgeRootRecord> {
  const enabled = input.enabled ?? true;
  const row = await executor
    .insertInto('knowledge_roots')
    .values({
      org_id: input.orgId,
      source_id: input.sourceId,
      path: input.path,
      enabled,
    })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'source_id', 'path']).doUpdateSet({ enabled }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();
  return { sourceId: row.source_id, path: row.path, enabled: Boolean(row.enabled) };
}

export async function deleteKnowledgeRoot(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  path: string,
): Promise<void> {
  await executor
    .deleteFrom('knowledge_roots')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .where('path', '=', path)
    .execute();
}

export async function readKnowledgeChunk(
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
