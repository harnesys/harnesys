import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import { DEFAULT_KNOWLEDGE_SETTINGS } from '../../../const.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type {
  KnowledgeIndexStatePatch,
  KnowledgeIndexStateRecord,
  KnowledgeIndexStatus,
  KnowledgeSettingsRecord,
  MemorySearchBackend,
  UpsertKnowledgeSettingsRequest,
} from './knowledge-index-types.ts';

export type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;

export async function getSettingsOrDefault(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<KnowledgeSettingsRecord> {
  const row = await executor
    .selectFrom('knowledge_settings')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .executeTakeFirst();
  if (row) {
    return toSettings(row);
  }
  const now = new Date().toISOString();
  const inserted = await executor
    .insertInto('knowledge_settings')
    .values({
      org_id: orgId,
      source_id: sourceId,
      entire_source: DEFAULT_KNOWLEDGE_SETTINGS.entireSource,
      backend: DEFAULT_KNOWLEDGE_SETTINGS.backend,
      embed_provider: DEFAULT_KNOWLEDGE_SETTINGS.embedProvider,
      embed_model: DEFAULT_KNOWLEDGE_SETTINGS.embedModel,
      watch_enabled: DEFAULT_KNOWLEDGE_SETTINGS.watchEnabled,
      updated_at: now,
    })
    .onConflict((conflict) => conflict.columns(['org_id', 'source_id']).doNothing())
    .returningAll()
    .executeTakeFirst();
  if (inserted) {
    return toSettings(inserted);
  }
  const raced = await executor
    .selectFrom('knowledge_settings')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .executeTakeFirstOrThrow();
  return toSettings(raced);
}

export async function findSettings(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<KnowledgeSettingsRecord | undefined> {
  const row = await executor
    .selectFrom('knowledge_settings')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .executeTakeFirst();
  return row ? toSettings(row) : undefined;
}

export async function putSettings(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  patch: UpsertKnowledgeSettingsRequest,
): Promise<KnowledgeSettingsRecord> {
  const current = await getSettingsOrDefault(executor, orgId, sourceId);
  const next: KnowledgeSettingsRecord = {
    sourceId,
    entireSource: patch.entireSource ?? current.entireSource,
    backend: patch.backend ?? current.backend,
    embedProvider: patch.embedProvider === undefined ? current.embedProvider : patch.embedProvider,
    embedModel: patch.embedModel === undefined ? current.embedModel : patch.embedModel,
    watchEnabled: patch.watchEnabled ?? current.watchEnabled,
    updatedAt: new Date().toISOString(),
  };
  await executor
    .insertInto('knowledge_settings')
    .values({
      org_id: orgId,
      source_id: next.sourceId,
      entire_source: next.entireSource,
      backend: next.backend,
      embed_provider: next.embedProvider,
      embed_model: next.embedModel,
      watch_enabled: next.watchEnabled,
      updated_at: next.updatedAt,
    })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'source_id']).doUpdateSet({
        entire_source: next.entireSource,
        backend: next.backend,
        embed_provider: next.embedProvider,
        embed_model: next.embedModel,
        watch_enabled: next.watchEnabled,
        updated_at: next.updatedAt,
      }),
    )
    .execute();
  return next;
}

export async function getIndexState(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<KnowledgeIndexStateRecord> {
  const row = await executor
    .selectFrom('knowledge_index_state')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .executeTakeFirst();
  if (row) {
    return toState(row);
  }
  return {
    sourceId,
    status: 'idle',
    phase: null,
    processed: 0,
    total: 0,
    lastError: null,
    startedAt: null,
    finishedAt: null,
  };
}

export async function listIndexStates(
  executor: OrgExecutor,
  orgId: string,
): Promise<KnowledgeIndexStateRecord[]> {
  const rows = await executor
    .selectFrom('knowledge_index_state')
    .selectAll()
    .where('org_id', '=', orgId)
    .execute();
  return rows.map(toState);
}

export async function upsertIndexState(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  patch: KnowledgeIndexStatePatch,
): Promise<KnowledgeIndexStateRecord> {
  const current = await getIndexState(executor, orgId, sourceId);
  const next: KnowledgeIndexStateRecord = {
    sourceId,
    status: patch.status ?? current.status,
    phase: patch.phase === undefined ? current.phase : patch.phase,
    processed: patch.processed ?? current.processed,
    total: patch.total ?? current.total,
    lastError: patch.lastError === undefined ? current.lastError : patch.lastError,
    startedAt: patch.startedAt === undefined ? current.startedAt : patch.startedAt,
    finishedAt: patch.finishedAt === undefined ? current.finishedAt : patch.finishedAt,
  };
  await executor
    .insertInto('knowledge_index_state')
    .values({
      org_id: orgId,
      source_id: sourceId,
      status: next.status,
      phase: next.phase,
      processed: next.processed,
      total: next.total,
      last_error: next.lastError,
      started_at: next.startedAt,
      finished_at: next.finishedAt,
    })
    .onConflict((conflict) =>
      conflict.columns(['org_id', 'source_id']).doUpdateSet({
        status: next.status,
        phase: next.phase,
        processed: next.processed,
        total: next.total,
        last_error: next.lastError,
        started_at: next.startedAt,
        finished_at: next.finishedAt,
      }),
    )
    .execute();
  return next;
}

export async function finishIndexState(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
  patch: KnowledgeIndexStatePatch,
): Promise<KnowledgeIndexStateRecord> {
  const next = await executor
    .updateTable('knowledge_index_state')
    .set({
      status: patch.status ?? 'idle',
      ...(patch.phase === undefined ? {} : { phase: patch.phase }),
      ...(patch.processed === undefined ? {} : { processed: patch.processed }),
      ...(patch.total === undefined ? {} : { total: patch.total }),
      ...(patch.lastError === undefined ? {} : { last_error: patch.lastError }),
      ...(patch.startedAt === undefined ? {} : { started_at: patch.startedAt }),
      ...(patch.finishedAt === undefined ? {} : { finished_at: patch.finishedAt }),
    })
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .where('status', '=', 'running')
    .returningAll()
    .executeTakeFirst();
  if (next) {
    return toState(next);
  }
  return getIndexState(executor, orgId, sourceId);
}

export async function bumpProcessed(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<void> {
  await executor
    .updateTable('knowledge_index_state')
    .set({ processed: sql`processed + 1` })
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .where('status', '=', 'running')
    .execute();
}

export async function resetRunningIndexStates(
  executor: OrgExecutor,
  orgId: string,
  finishedAt: string,
): Promise<number> {
  const updated = await executor
    .updateTable('knowledge_index_state')
    .set({
      status: 'idle',
      phase: null,
      finished_at: finishedAt,
    })
    .where('org_id', '=', orgId)
    .where('status', '=', 'running')
    .returning('source_id')
    .execute();
  return updated.length;
}

function toSettings(row: {
  source_id: string;
  entire_source: boolean | number;
  backend: string;
  embed_provider: string | null;
  embed_model: string | null;
  watch_enabled: boolean | number;
  updated_at: string;
}): KnowledgeSettingsRecord {
  return {
    sourceId: row.source_id,
    entireSource: Boolean(row.entire_source),
    backend: backendOf(row.backend),
    embedProvider: row.embed_provider,
    embedModel: row.embed_model,
    watchEnabled: Boolean(row.watch_enabled),
    updatedAt: row.updated_at,
  };
}

function toState(row: {
  source_id: string;
  status: string;
  phase: string | null;
  processed: number;
  total: number;
  last_error: string | null;
  started_at: string | null;
  finished_at: string | null;
}): KnowledgeIndexStateRecord {
  return {
    sourceId: row.source_id,
    status: statusOf(row.status),
    phase: row.phase,
    processed: row.processed,
    total: row.total,
    lastError: row.last_error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

function backendOf(value: string): MemorySearchBackend {
  return value === 'vector' ? 'vector' : 'fts';
}

function statusOf(value: string): KnowledgeIndexStatus {
  if (value === 'running') {
    return 'running';
  }
  if (value === 'error') {
    return 'error';
  }
  return 'idle';
}
