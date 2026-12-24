import { MEMORY_REFLECT_FACTS_LIMIT, type SemanticScope } from 'harnesys';
import type {
  AppliedMemoryFact,
  MemoryFactInsertWrite,
  MemoryFactSnapshot,
  MemoryFactUpdateWrite,
  MemoryFactWrite,
} from '../../domain/agent/agent-memory.port.ts';
import type { OrgExecutor } from '../memory/org-memory-consolidation.store.ts';
import {
  type EmbeddingOwner,
  storeEmbedding,
  storeEmbeddingFailure,
} from '../runtime/packs/org-semantic-index.ts';

export type MemoryFactVector = { vector: number[]; model: string } | { error: string };

export async function factRowsOf(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  scope: SemanticScope,
  limit = MEMORY_REFLECT_FACTS_LIMIT,
): Promise<MemoryFactSnapshot[]> {
  const rows = await executor
    .selectFrom('memory_facts')
    .select(['id', 'text', 'key', 'importance'])
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .where('scope', '=', scope)
    .where('superseded_by', 'is', null)
    .where('archived_at', 'is', null)
    .orderBy('updated_at', 'desc')
    .orderBy('id', 'asc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    text: row.text,
    key: row.key,
    importance: row.importance,
  }));
}

export async function writeFact(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  fact: MemoryFactWrite,
  vector: MemoryFactVector | undefined,
): Promise<AppliedMemoryFact> {
  if (fact.action === 'update') {
    return updateFact(executor, orgId, agentName, fact, vector);
  }
  return upsertFact(executor, orgId, agentName, fact, vector);
}

async function updateFact(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  fact: MemoryFactUpdateWrite,
  vector: MemoryFactVector | undefined,
): Promise<AppliedMemoryFact> {
  const row = await executor
    .selectFrom('memory_facts')
    .select('id')
    .where('id', '=', fact.factId)
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .executeTakeFirst();
  if (row === undefined) {
    throw new Error(`memory fact ${fact.factId} not found for agent ${agentName}`);
  }
  await executor
    .updateTable('memory_facts')
    .set({ text: fact.text, updated_at: new Date().toISOString() })
    .where('id', '=', fact.factId)
    .where('org_id', '=', orgId)
    .execute();
  await setFactImportance(executor, { orgId, agentName }, fact.factId, fact.importance);
  await writeVector(executor, { orgId, agentName }, fact.factId, vector);
  if (fact.supersedes !== undefined) {
    await executor
      .updateTable('memory_facts')
      .set({ superseded_by: fact.factId })
      .where('id', '=', fact.supersedes)
      .where('org_id', '=', orgId)
      .where('agent_name', '=', agentName)
      .execute();
  }
  return { factId: fact.factId, action: 'updated', text: fact.text };
}

async function upsertFact(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  fact: MemoryFactInsertWrite,
  vector: MemoryFactVector | undefined,
): Promise<AppliedMemoryFact> {
  const now = new Date().toISOString();
  const existing =
    fact.key === undefined
      ? undefined
      : await findKeyed(executor, orgId, agentName, fact.key, fact);
  let factId: string;
  if (existing !== undefined) {
    factId = existing.id;
    await executor
      .updateTable('memory_facts')
      .set({
        text: fact.text,
        source: fact.source,
        thread_id: fact.threadId ?? existing.threadId,
        updated_at: now,
        archived_at: null,
        superseded_by: null,
        promoted_at: null,
      })
      .where('id', '=', factId)
      .where('org_id', '=', orgId)
      .execute();
  } else {
    factId = crypto.randomUUID();
    await executor
      .insertInto('memory_facts')
      .values({
        id: factId,
        org_id: orgId,
        agent_name: agentName,
        scope: fact.scope,
        text: fact.text,
        key: fact.key ?? null,
        thread_id: fact.threadId ?? null,
        source: fact.source,
        created_at: now,
        updated_at: now,
        last_accessed_at: null,
        superseded_by: null,
        archived_at: null,
        promoted_at: null,
        embedding: null,
        embedding_model: null,
        embed_error: null,
      })
      .execute();
  }
  await setFactImportance(executor, { orgId, agentName }, factId, fact.importance);
  await writeVector(executor, { orgId, agentName }, factId, vector);
  if (fact.action === 'supersede' && fact.supersedes !== undefined) {
    await executor
      .updateTable('memory_facts')
      .set({ superseded_by: factId })
      .where('id', '=', fact.supersedes)
      .where('org_id', '=', orgId)
      .execute();
  }
  return { factId, action: 'added', text: fact.text };
}

async function findKeyed(
  executor: OrgExecutor,
  orgId: string,
  agentName: string,
  key: string,
  fact: MemoryFactInsertWrite,
): Promise<{ id: string; threadId: string | null } | undefined> {
  const query = executor
    .selectFrom('memory_facts')
    .select(['id', 'thread_id'])
    .where('org_id', '=', orgId)
    .where('agent_name', '=', agentName)
    .where('scope', '=', fact.scope)
    .where('key', '=', key);
  const row = await (fact.scope === 'session'
    ? query.where('thread_id', '=', fact.threadId ?? null)
    : query
  ).executeTakeFirst();
  return row === undefined ? undefined : { id: row.id, threadId: row.thread_id };
}

async function setFactImportance(
  executor: OrgExecutor,
  owner: EmbeddingOwner,
  id: string,
  importance: number | undefined,
): Promise<void> {
  if (importance === undefined) {
    return;
  }
  await executor
    .updateTable('memory_facts')
    .set({ importance })
    .where('org_id', '=', owner.orgId)
    .where('agent_name', '=', owner.agentName)
    .where('id', '=', id)
    .execute();
}

async function writeVector(
  executor: OrgExecutor,
  owner: EmbeddingOwner,
  id: string,
  vector: MemoryFactVector | undefined,
): Promise<void> {
  if (vector === undefined) {
    return;
  }
  if ('error' in vector) {
    await storeEmbeddingFailure(executor, owner, id, new Error(vector.error));
    return;
  }
  await storeEmbedding(executor, owner, id, vector.vector, vector.model);
}

export function embeddingErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'embedding failed';
}
