import type {
  KnowledgeFileStatus,
  KnowledgeFilesByStatus,
  KnowledgeRootRecord,
  KnowledgeSourceIndexConfig,
} from '@harnesys/studio-shared';
import type { KnowledgeHit, KnowledgeReadResult } from 'harnesys';
import type { UpsertKnowledgeRootInput } from '../../domain/knowledge/knowledge-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import {
  countChunks as countChunkRows,
  countStaleChunks as countStaleChunkRows,
  deleteChunksForUri as deleteChunkRowsForUri,
  deleteOrphanChunks as deleteOrphanChunkRows,
  insertChunks as insertChunkRows,
  type KnowledgeChunkInsertInput,
  readChunk as readChunkRow,
  uriHasEmbeddings as uriHasEmbeddingRows,
} from '../persistence/knowledge/knowledge-chunk-store.ts';
import {
  type KnowledgeQueryVector,
  searchKnowledgeFts,
  searchKnowledgeVector,
} from '../persistence/knowledge/knowledge-search.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { deleteKnowledgeForSource } from './knowledge-delete.ts';
import {
  countFilesByStatus as countFileStatuses,
  deleteFileAndChunks as deleteFileRowsAndChunks,
  deleteUriPrefix as deleteFileRowsByPrefix,
  deleteMissingFiles as deleteMissingFileRows,
  getFile as getFileRow,
  listFiles as listFileRows,
  listFileUris as listFileUrisOf,
  upsertFile as upsertFileRow,
} from './knowledge-file-store.ts';
import { listSourceIndexConfigs as listSourceIndexConfigRows } from './knowledge-index-configs.ts';
import {
  bumpProcessed as bumpProcessedRow,
  findSettings,
  finishIndexState,
  getIndexState,
  getSettingsOrDefault,
  listIndexStates,
  type OrgExecutor,
  putSettings as putSettingsRow,
  resetRunningIndexStates,
  upsertIndexState,
} from './knowledge-index-settings.ts';
import type {
  KnowledgeFileRecord,
  KnowledgeIndexStatePatch,
  KnowledgeIndexStateRecord,
  KnowledgeSettingsRecord,
  UpsertKnowledgeFileInput,
  UpsertKnowledgeSettingsRequest,
} from './knowledge-index-types.ts';
import {
  deleteKnowledgeRoot,
  listKnowledgeRoots,
  upsertKnowledgeRoot,
} from './knowledge-root-store.ts';

export class KnowledgeIndexRepo {
  constructor(private readonly session: OrgSession) {}

  get orgId(): string {
    return this.session.orgId;
  }

  private readExecutor(): OrgExecutor {
    return kyselyExecutorFor(this.orgId, this.session);
  }

  listRoots(sourceId: string): Promise<KnowledgeRootRecord[]> {
    return listKnowledgeRoots(this.readExecutor(), this.orgId, sourceId);
  }

  upsertRoot(input: UpsertKnowledgeRootInput): Promise<KnowledgeRootRecord> {
    return orgTransactions().runInTransaction(
      this.orgId,
      () => upsertKnowledgeRoot(writeExecutorFor(this.orgId), input),
      'knowledge root upsert',
    );
  }

  async deleteRoot(sourceId: string, path: string): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => deleteKnowledgeRoot(writeExecutorFor(this.orgId), this.orgId, sourceId, path),
      'knowledge root delete',
    );
  }

  countChunks(sourceId: string): Promise<number> {
    return countChunkRows(this.readExecutor(), this.orgId, sourceId);
  }

  readChunk(sourceId: string, id: string): Promise<KnowledgeReadResult> {
    return readChunkRow(this.readExecutor(), this.orgId, sourceId, id);
  }

  async deleteForSource(sourceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => deleteKnowledgeForSource(writeExecutorFor(this.orgId), this.orgId, sourceId),
      'knowledge delete source',
    );
  }

  findSettings(sourceId: string): Promise<KnowledgeSettingsRecord | undefined> {
    return findSettings(this.readExecutor(), this.orgId, sourceId);
  }

  getSettingsOrDefault(sourceId: string): Promise<KnowledgeSettingsRecord> {
    return orgTransactions().runInTransaction(
      this.orgId,
      () => getSettingsOrDefault(writeExecutorFor(this.orgId), this.orgId, sourceId),
      'knowledge settings get',
    );
  }

  putSettings(
    sourceId: string,
    patch: UpsertKnowledgeSettingsRequest,
  ): Promise<KnowledgeSettingsRecord> {
    return orgTransactions().runInTransaction(
      this.orgId,
      () => putSettingsRow(writeExecutorFor(this.orgId), this.orgId, sourceId, patch),
      'knowledge settings put',
    );
  }

  getState(sourceId: string): Promise<KnowledgeIndexStateRecord> {
    return getIndexState(this.readExecutor(), this.orgId, sourceId);
  }

  listStates(): Promise<KnowledgeIndexStateRecord[]> {
    return listIndexStates(this.readExecutor(), this.orgId);
  }

  listSourceIndexConfigs(): Promise<KnowledgeSourceIndexConfig[]> {
    return listSourceIndexConfigRows(this.readExecutor(), this.orgId);
  }

  upsertState(
    sourceId: string,
    patch: KnowledgeIndexStatePatch,
  ): Promise<KnowledgeIndexStateRecord> {
    return orgTransactions().runInTransaction(
      this.orgId,
      () => upsertIndexState(writeExecutorFor(this.orgId), this.orgId, sourceId, patch),
      'knowledge state upsert',
    );
  }

  finishState(
    sourceId: string,
    patch: KnowledgeIndexStatePatch,
  ): Promise<KnowledgeIndexStateRecord> {
    return orgTransactions().runInTransaction(
      this.orgId,
      () => finishIndexState(writeExecutorFor(this.orgId), this.orgId, sourceId, patch),
      'knowledge state finish',
    );
  }

  async bumpProcessed(sourceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => bumpProcessedRow(writeExecutorFor(this.orgId), this.orgId, sourceId),
      'knowledge bump processed',
    );
  }

  async resetRunningStates(finishedAt: string): Promise<number> {
    return orgTransactions().runInTransaction(
      this.orgId,
      () => resetRunningIndexStates(writeExecutorFor(this.orgId), this.orgId, finishedAt),
      'knowledge state reset running',
    );
  }

  listFiles(sourceId: string, status?: KnowledgeFileStatus): Promise<KnowledgeFileRecord[]> {
    return listFileRows(this.readExecutor(), this.orgId, sourceId, status);
  }

  countFilesByStatus(sourceId: string): Promise<KnowledgeFilesByStatus> {
    return countFileStatuses(this.readExecutor(), this.orgId, sourceId);
  }

  getFile(sourceId: string, uri: string): Promise<KnowledgeFileRecord | undefined> {
    return getFileRow(this.readExecutor(), this.orgId, sourceId, uri);
  }

  uriHasEmbeddings(sourceId: string, uri: string): Promise<boolean> {
    return uriHasEmbeddingRows(this.readExecutor(), this.session, this.orgId, sourceId, uri);
  }

  async upsertFile(input: UpsertKnowledgeFileInput): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => upsertFileRow(writeExecutorFor(this.orgId), this.orgId, input),
      'knowledge file upsert',
    );
  }

  listFileUris(sourceId: string): Promise<string[]> {
    return listFileUrisOf(this.readExecutor(), this.orgId, sourceId);
  }

  async deleteFileAndChunks(sourceId: string, uri: string): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => deleteFileRowsAndChunks(writeExecutorFor(this.orgId), this.orgId, sourceId, uri),
      'knowledge file delete',
    );
  }

  async deleteUriPrefix(sourceId: string, prefix: string): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => deleteFileRowsByPrefix(writeExecutorFor(this.orgId), this.orgId, sourceId, prefix),
      'knowledge uri prefix delete',
    );
  }

  async deleteMissingFiles(sourceId: string, seenUris: ReadonlySet<string>): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => deleteMissingFileRows(writeExecutorFor(this.orgId), this.orgId, sourceId, seenUris),
      'knowledge missing files delete',
    );
  }

  async deleteChunksForUri(sourceId: string, uri: string): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      () => deleteChunkRowsForUri(writeExecutorFor(this.orgId), this.orgId, sourceId, uri),
      'knowledge chunks delete',
    );
  }

  async deleteOrphanChunks(sourceId: string, seenUris: ReadonlySet<string>): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      async () =>
        await deleteOrphanChunkRows(
          writeExecutorFor(this.orgId),
          this.orgId,
          sourceId,
          seenUris,
          new Set(await this.listFileUris(sourceId)),
        ),
      'knowledge orphan chunks delete',
    );
  }

  async insertChunks(rows: KnowledgeChunkInsertInput[]): Promise<void> {
    await orgTransactions().runInTransaction(
      this.orgId,
      async () =>
        await insertChunkRows(writeExecutorFor(this.orgId), this.session, this.orgId, rows),
      'knowledge chunks insert',
    );
  }

  countStaleChunks(sourceId: string, embedRef: string | null): Promise<number> {
    return countStaleChunkRows(this.readExecutor(), this.session, this.orgId, sourceId, embedRef);
  }

  searchFts(sourceId: string, query: string, limit: number, dir?: string): Promise<KnowledgeHit[]> {
    return searchKnowledgeFts({
      executor: this.readExecutor(),
      session: this.session,
      orgId: this.orgId,
      sourceId,
      query,
      limit,
      ...(dir === undefined ? {} : { dir }),
    });
  }

  searchVector(
    sourceId: string,
    limit: number,
    queryVector: KnowledgeQueryVector,
    dir?: string,
  ): Promise<KnowledgeHit[]> {
    return searchKnowledgeVector({
      executor: this.readExecutor(),
      session: this.session,
      orgId: this.orgId,
      sourceId,
      limit,
      ...(dir === undefined ? {} : { dir }),
      queryVector,
    });
  }
}
