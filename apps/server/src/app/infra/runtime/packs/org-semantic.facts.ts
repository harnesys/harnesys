import type {
  MemoryRecord,
  MemoryScopeId,
  SemanticScope,
  SemanticTarget,
  SemanticUpsertInput,
} from 'harnesys';
import { memoryEmbeddingState } from 'harnesys';
import type { ExpressionBuilder, Selectable } from 'kysely';
import type { OrgExecutor } from '../../org-sqlite/org-executor.ts';
import type { MemoryFactsTable, OrgDB } from '../../persistence/schema/org-db.ts';
import { applyEmbedding, type PreparedEmbedding } from './org-semantic-embedding.ts';
import { toMemoryRecord } from './org-semantic-rows.ts';

export type MemoryFactRow = Selectable<MemoryFactsTable>;
type VisibilityBuilder = ExpressionBuilder<OrgDB, 'memory_facts'>;

export function visibilityOf(eb: VisibilityBuilder, scopeId: MemoryScopeId) {
  return eb.or([
    eb('scope', '=', 'long'),
    scopeId.threadId === undefined
      ? eb('thread_id', 'is', null)
      : eb('thread_id', '=', scopeId.threadId),
  ]);
}

export async function targetRowOf(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  target: SemanticTarget,
  options: { includeArchived?: boolean } = {},
): Promise<MemoryFactRow | null> {
  const id = target.id === '' ? undefined : target.id;
  const key = target.key === '' ? undefined : target.key;
  if ((id === undefined) === (key === undefined)) {
    throw new Error('Provide exactly one of id or key');
  }
  const base = executor
    .selectFrom('memory_facts')
    .selectAll()
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .where((eb) => visibilityOf(eb, scopeId));
  const scoped =
    options.includeArchived === true
      ? base
      : base.where('archived_at', 'is', null).where('superseded_by', 'is', null);
  if (id !== undefined) {
    const rows = await scoped.where('id', '=', id).execute();
    return rows[0] ?? null;
  }
  const query = target.scope === undefined ? scoped : scoped.where('scope', '=', target.scope);
  const rows = await query.where('key', '=', key ?? '').execute();
  if (rows.length > 1) {
    throw new Error(`memory key ${key} is ambiguous; pass scope`);
  }
  return rows[0] ?? null;
}

export async function findKeyedRow(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  scope: SemanticScope,
  key: string,
  threadId: string | undefined,
): Promise<MemoryFactRow | null> {
  const query = executor
    .selectFrom('memory_facts')
    .selectAll()
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .where('scope', '=', scope)
    .where('key', '=', key);
  let scoped = query;
  if (scope === 'session') {
    scoped =
      threadId === undefined
        ? query.where('thread_id', 'is', null)
        : query.where('thread_id', '=', threadId);
  }
  const row = await scoped.executeTakeFirst();
  return row ?? null;
}

export async function writeFactRow(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  input: SemanticUpsertInput,
  preparedEmbedding: PreparedEmbedding,
): Promise<MemoryRecord> {
  const now = new Date().toISOString();
  if (input.key !== undefined) {
    const existing = await findKeyedRow(executor, scopeId, input.scope, input.key, input.threadId);
    if (existing !== null) {
      const threadId = input.threadId ?? existing.thread_id;
      const importance = input.importance ?? existing.importance;
      await executor
        .updateTable('memory_facts')
        .set({
          text: input.text,
          source: input.source,
          thread_id: threadId,
          importance,
          updated_at: now,
          archived_at: null,
          superseded_by: null,
          promoted_at: null,
        })
        .where('id', '=', existing.id)
        .where('org_id', '=', scopeId.orgId)
        .execute();
      const embedding = await applyEmbedding(scopeId, existing.id, preparedEmbedding);
      return {
        ...toMemoryRecord({ ...existing, promoted_at: null }),
        text: input.text,
        source: input.source,
        threadId: threadId ?? undefined,
        importance,
        updatedAt: now,
        archivedAt: null,
        supersededBy: null,
        ...embedding,
        embeddingState: memoryEmbeddingState(embedding),
      };
    }
  }
  const id = crypto.randomUUID();
  await executor
    .insertInto('memory_facts')
    .values({
      id,
      org_id: scopeId.orgId,
      agent_name: scopeId.agentName,
      scope: input.scope,
      text: input.text,
      key: input.key ?? null,
      thread_id: input.threadId ?? null,
      source: input.source,
      created_at: now,
      updated_at: now,
      importance: input.importance ?? 5,
      last_accessed_at: null,
      superseded_by: null,
      archived_at: null,
      promoted_at: null,
      embedding: null,
      embedding_model: null,
      embed_error: null,
    })
    .execute();
  const embedding = await applyEmbedding(scopeId, id, preparedEmbedding);
  return {
    id,
    scope: input.scope,
    text: input.text,
    key: input.key,
    createdAt: now,
    updatedAt: now,
    source: input.source,
    threadId: input.threadId,
    importance: input.importance ?? 5,
    archivedAt: null,
    supersededBy: null,
    ...embedding,
    embeddingState: memoryEmbeddingState(embedding),
  };
}

export async function assertSupersedes(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const rows = await executor
    .selectFrom('memory_facts')
    .select('id')
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .where((eb) => visibilityOf(eb, scopeId))
    .where('id', 'in', [...ids])
    .execute();
  const found = new Set(rows.map((row) => row.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new Error(`memory facts not found: ${missing.join(', ')}`);
  }
}

export async function markSuperseded(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  ids: readonly string[],
  byId: string,
): Promise<string[]> {
  const targets = ids.filter((id) => id !== byId);
  if (targets.length === 0) {
    return [];
  }
  await executor
    .updateTable('memory_facts')
    .set({ superseded_by: byId })
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .where('id', 'in', targets)
    .where('archived_at', 'is', null)
    .where('superseded_by', 'is', null)
    .execute();
  return targets;
}

export async function activeRowsByIds(
  executor: OrgExecutor,
  scopeId: MemoryScopeId,
  ids: readonly string[],
): Promise<{ rows: MemoryFactRow[]; notFound: string[] }> {
  if (ids.length === 0) {
    return { rows: [], notFound: [] };
  }
  const rows = await executor
    .selectFrom('memory_facts')
    .selectAll()
    .where('org_id', '=', scopeId.orgId)
    .where('agent_name', '=', scopeId.agentName)
    .where((eb) => visibilityOf(eb, scopeId))
    .where('id', 'in', [...ids])
    .where('archived_at', 'is', null)
    .where('superseded_by', 'is', null)
    .execute();
  const found = new Set(rows.map((row) => row.id));
  return { rows, notFound: ids.filter((id) => !found.has(id)) };
}
