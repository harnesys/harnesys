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
import {
  KnowledgeStorePort,
  type UpsertKnowledgeRootInput,
} from '../../domain/knowledge/knowledge-store.port.ts';
import type { HostConfig } from '../../domain/machine/machine-config.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
  MaterializationRevisionDecision,
  UpsertMaterializationInput,
} from '../../domain/source/source-materialization.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import type { KnowledgeIndexRepo } from './knowledge-index-repo.ts';

export const KNOWLEDGE_SOURCE_ID = 'src-knowledge';
export const KNOWLEDGE_HOST_ID = 'host-knowledge';

export class FakeMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: KNOWLEDGE_HOST_ID, name: 'local', listen: ':0', token: '' };
  }

  set(): void {
    throw new Error('not used');
  }
}

export class FakeSources extends SourceRegistryPort {
  async findById(_orgId: string, sourceId: string): Promise<SourceRecord> {
    return {
      id: sourceId,
      orgId: 'org',
      name: 'knowledge source',
      description: null,
      distribution: { kind: 'host-bound', hostId: KNOWLEDGE_HOST_ID },
      uiVisibility: 'org',
      isDefault: false,
      vcs: null,
      availability: { hostIds: [KNOWLEDGE_HOST_ID] },
      lspJson: null,
      fingerprintJson: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
  }

  async list(): Promise<SourceRecord[]> {
    throw new Error('not used');
  }

  async findBySourceId(): Promise<SourceRecord | null> {
    throw new Error('not used');
  }

  async findDefaultSource(): Promise<SourceRecord | null> {
    throw new Error('not used');
  }

  async setDefaultSource(): Promise<void> {}

  async insert(): Promise<void> {
    throw new Error('not used');
  }

  async updateVisibility(): Promise<void> {
    throw new Error('not used');
  }

  async updateName(): Promise<void> {
    throw new Error('not used');
  }

  async updateDistribution(): Promise<void> {
    throw new Error('not used');
  }

  async updateVcs(): Promise<void> {
    throw new Error('not used');
  }

  async updateAvailability(): Promise<void> {
    throw new Error('not used');
  }

  async updateLspJson(): Promise<void> {
    throw new Error('not used');
  }

  async updateFingerprint(): Promise<void> {
    throw new Error('not used');
  }

  async remove(): Promise<void> {
    throw new Error('not used');
  }
}

export class FakeMaterializations extends SourceMaterializationPort {
  async find(): Promise<MaterializationRecord | null> {
    return {
      orgId: 'org',
      sourceId: KNOWLEDGE_SOURCE_ID,
      hostId: KNOWLEDGE_HOST_ID,
      origin: 'attached',
      localPath: '/tmp/knowledge-source',
      pathKey: '/tmp/knowledge-source',
      layoutVersion: 2,
      operationId: 'op-1',
      state: 'ready',
      lastError: null,
      revision: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      lastConflictPaths: [],
      refreshRequired: false,
    };
  }

  async findByOperationId(): Promise<MaterializationRecord | null> {
    return null;
  }

  async listForSource(): Promise<MaterializationRecord[]> {
    return [];
  }

  async listForHost(): Promise<MaterializationRecord[]> {
    return [];
  }

  async upsert(_input: UpsertMaterializationInput): Promise<void> {
    throw new Error('not used');
  }

  async removeForSource(): Promise<void> {
    throw new Error('not used');
  }

  async findProjection(): Promise<MaterializationProjectionRecord | null> {
    return null;
  }

  async listProjectionsForSource(): Promise<MaterializationProjectionRecord[]> {
    return [];
  }

  async listProjectionsForHost(): Promise<MaterializationProjectionRecord[]> {
    return [];
  }

  async upsertProjection(): Promise<MaterializationRevisionDecision> {
    throw new Error('not used');
  }
}

export class RepoKnowledgeStore extends KnowledgeStorePort {
  constructor(private readonly repo: KnowledgeIndexRepo) {
    super();
  }

  listRoots(_orgId: string, sourceId: string): Promise<KnowledgeRootRecord[]> {
    return this.repo.listRoots(sourceId);
  }

  upsertRoot(input: UpsertKnowledgeRootInput): Promise<KnowledgeRootRecord> {
    return this.repo.upsertRoot(input);
  }

  async deleteRoot(_orgId: string, sourceId: string, path: string): Promise<void> {
    await this.repo.deleteRoot(sourceId, path);
  }

  countChunks(_orgId: string, sourceId: string): Promise<number> {
    return this.repo.countChunks(sourceId);
  }

  countFilesByStatus(_orgId: string, sourceId: string): Promise<KnowledgeFilesByStatus> {
    return this.repo.countFilesByStatus(sourceId);
  }

  getSettings(_orgId: string, sourceId: string): Promise<KnowledgeSettings> {
    return this.repo.getSettingsOrDefault(sourceId);
  }

  putSettings(
    _orgId: string,
    sourceId: string,
    patch: UpsertKnowledgeSettingsRequest,
  ): Promise<KnowledgeSettings> {
    return this.repo.putSettings(sourceId, patch);
  }

  listFiles(
    _orgId: string,
    sourceId: string,
    status?: KnowledgeFileStatus,
  ): Promise<KnowledgeFileRecord[]> {
    return this.repo.listFiles(sourceId, status);
  }

  getIndexState(_orgId: string, sourceId: string): Promise<KnowledgeIndexState> {
    return this.repo.getState(sourceId);
  }

  async getStats(orgId: string, sourceId: string): Promise<KnowledgeStats> {
    const [chunkCount, filesByStatus] = await Promise.all([
      this.countChunks(orgId, sourceId),
      this.countFilesByStatus(orgId, sourceId),
    ]);
    return { chunkCount, filesByStatus };
  }

  async readChunk(_orgId: string, sourceId: string, id: string): Promise<KnowledgeReadResult> {
    return this.repo.readChunk(sourceId, id);
  }

  async deleteForSource(_orgId: string, sourceId: string): Promise<void> {
    await this.repo.deleteForSource(sourceId);
  }
}
