import type {
  KnowledgeFileRecord,
  KnowledgeFileStatus,
  KnowledgeFilesByStatus,
  KnowledgeIndexState,
  KnowledgeRootRecord,
  KnowledgeSettings,
  KnowledgeStats,
  UpsertKnowledgeSettingsRequest,
} from '@harnesys/studio-shared';
import type { KnowledgeReadResult } from 'harnesys';

export interface UpsertKnowledgeRootInput {
  orgId: string;
  sourceId: string;
  path: string;
  enabled?: boolean;
}

export abstract class KnowledgeStorePort {
  abstract listRoots(orgId: string, sourceId: string): Promise<KnowledgeRootRecord[]>;
  abstract upsertRoot(input: UpsertKnowledgeRootInput): Promise<KnowledgeRootRecord>;
  abstract deleteRoot(orgId: string, sourceId: string, path: string): Promise<void>;
  abstract countChunks(orgId: string, sourceId: string): Promise<number>;
  abstract countFilesByStatus(orgId: string, sourceId: string): Promise<KnowledgeFilesByStatus>;
  abstract getSettings(orgId: string, sourceId: string): Promise<KnowledgeSettings>;
  abstract putSettings(
    orgId: string,
    sourceId: string,
    patch: UpsertKnowledgeSettingsRequest,
  ): Promise<KnowledgeSettings>;
  abstract listFiles(
    orgId: string,
    sourceId: string,
    status?: KnowledgeFileStatus,
  ): Promise<KnowledgeFileRecord[]>;
  abstract getIndexState(orgId: string, sourceId: string): Promise<KnowledgeIndexState>;
  abstract getStats(orgId: string, sourceId: string): Promise<KnowledgeStats>;
  abstract readChunk(orgId: string, sourceId: string, id: string): Promise<KnowledgeReadResult>;
  abstract deleteForSource(orgId: string, sourceId: string): Promise<void>;
}
