import type {
  KnowledgeFileStatus,
  KnowledgeFilesByStatus,
  KnowledgeRootRecord,
} from '@harnesys/studio-shared';
import type { KnowledgeHit, KnowledgeReadResult } from 'harnesys';
import type { UpsertKnowledgeRootInput } from '../../domain/knowledge/knowledge-store.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import {
  countChunks as countChunkRows,
  countStaleChunks as countStaleChunkRows,
  deleteChunksForUri as deleteChunkRowsForUri,
  deleteOrphanChunks as deleteOrphanChunkRows,
  insertChunks as insertChunkRows,
  type KnowledgeChunkInsertInput,
  readChunk as readChunkRow,
  uriHasEmbeddings as uriHasEmbeddingRows,
} from './knowledge-chunk-store.ts';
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
import {
  bumpProcessed as bumpProcessedRow,
  finishIndexState,
  getIndexState,
  getSettingsOrDefault,
  listIndexStates,
  type OrgExecutor,
  putSettings as putSettingsRow,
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
import {
  type KnowledgeQueryVector,
  searchKnowledgeFts,
  searchKnowledgeVector,
} from './knowledge-search.ts';

export class KnowledgeIndexRepo {
  constructor(private readonly session: OrgSession) {}

  get orgId(): string {
    return this.session.orgId;
  }

  private readExecutor(): OrgExecutor {
    return kyselyExecutorFor(this.orgId, this.session);
  }

  private writeExecutor(): OrgExecutor {
    return transactionExecutorOf(this.orgId) ?? this.session.kysely;
  }

  listRoots(sourceId: string): Promise<KnowledgeRootRecord[]> {
    return listKnowledgeRoots(this.readExecutor(), this.orgId, sourceId);
  }

  upsertRoot(input: UpsertKnowledgeRootInput): Promise<KnowledgeRootRecord> {
    return upsertKnowledgeRoot(this.writeExecutor(), input);
  }

  async deleteRoot(sourceId: string, path: string): Promise<void> {
    await deleteKnowledgeRoot(this.writeExecutor(), this.orgId, sourceId, path);
  }

  countChunks(sourceId: string): Promise<number> {
    return countChunkRows(this.readExecutor(), this.orgId, sourceId);
  }

  readChunk(sourceId: string, id: string): Promise<KnowledgeReadResult> {
    return readChunkRow(this.readExecutor(), this.orgId, sourceId, id);
  }

  async deleteForSource(sourceId: string): Promise<void> {
    await deleteKnowledgeForSource(this.writeExecutor(), this.orgId, sourceId);
  }

  getSettingsOrDefault(sourceId: string): Promise<KnowledgeSettingsRecord> {
    return getSettingsOrDefault(this.writeExecutor(), this.orgId, sourceId);
  }

  putSettings(
    sourceId: string,
    patch: UpsertKnowledgeSettingsRequest,
  ): Promise<KnowledgeSettingsRecord> {
    return putSettingsRow(this.writeExecutor(), this.orgId, sourceId, patch);
  }

  getState(sourceId: string): Promise<KnowledgeIndexStateRecord> {
    return getIndexState(this.readExecutor(), this.orgId, sourceId);
  }

  listStates(): Promise<KnowledgeIndexStateRecord[]> {
    return listIndexStates(this.readExecutor(), this.orgId);
  }

  upsertState(
    sourceId: string,
    patch: KnowledgeIndexStatePatch,
  ): Promise<KnowledgeIndexStateRecord> {
    return upsertIndexState(this.writeExecutor(), this.orgId, sourceId, patch);
  }

  finishState(
    sourceId: string,
    patch: KnowledgeIndexStatePatch,
  ): Promise<KnowledgeIndexStateRecord> {
    return finishIndexState(this.writeExecutor(), this.orgId, sourceId, patch);
  }

  async bumpProcessed(sourceId: string): Promise<void> {
    await bumpProcessedRow(this.writeExecutor(), this.orgId, sourceId);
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
    return uriHasEmbeddingRows(
      this.readExecutor(),
      this.session.dialect,
      this.orgId,
      sourceId,
      uri,
    );
  }

  async upsertFile(input: UpsertKnowledgeFileInput): Promise<void> {
    await upsertFileRow(this.writeExecutor(), this.orgId, input);
  }

  listFileUris(sourceId: string): Promise<string[]> {
    return listFileUrisOf(this.readExecutor(), this.orgId, sourceId);
  }

  async deleteFileAndChunks(sourceId: string, uri: string): Promise<void> {
    await deleteFileRowsAndChunks(this.writeExecutor(), this.orgId, sourceId, uri);
  }

  async deleteUriPrefix(sourceId: string, prefix: string): Promise<void> {
    await deleteFileRowsByPrefix(this.writeExecutor(), this.orgId, sourceId, prefix);
  }

  async deleteMissingFiles(sourceId: string, seenUris: ReadonlySet<string>): Promise<void> {
    await deleteMissingFileRows(this.writeExecutor(), this.orgId, sourceId, seenUris);
  }

  async deleteChunksForUri(sourceId: string, uri: string): Promise<void> {
    await deleteChunkRowsForUri(this.writeExecutor(), this.orgId, sourceId, uri);
  }

  async deleteOrphanChunks(sourceId: string, seenUris: ReadonlySet<string>): Promise<void> {
    await deleteOrphanChunkRows(
      this.writeExecutor(),
      this.orgId,
      sourceId,
      seenUris,
      new Set(await this.listFileUris(sourceId)),
    );
  }

  async insertChunks(rows: KnowledgeChunkInsertInput[]): Promise<void> {
    await insertChunkRows(this.writeExecutor(), this.session.dialect, this.orgId, rows);
  }

  countStaleChunks(sourceId: string, embedRef: string | null): Promise<number> {
    return countStaleChunkRows(
      this.readExecutor(),
      this.session.dialect,
      this.orgId,
      sourceId,
      embedRef,
    );
  }

  searchFts(sourceId: string, query: string, limit: number): Promise<KnowledgeHit[]> {
    return searchKnowledgeFts({
      executor: this.readExecutor(),
      dialect: this.session.dialect,
      orgId: this.orgId,
      sourceId,
      query,
      limit,
    });
  }

  searchVector(
    sourceId: string,
    limit: number,
    queryVector: KnowledgeQueryVector,
  ): Promise<KnowledgeHit[]> {
    return searchKnowledgeVector({
      executor: this.readExecutor(),
      dialect: this.session.dialect,
      orgId: this.orgId,
      sourceId,
      limit,
      queryVector,
    });
  }
}
