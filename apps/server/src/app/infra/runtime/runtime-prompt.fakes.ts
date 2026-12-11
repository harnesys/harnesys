import type { MaterializationOrigin, MaterializationState, SourceVcs } from '@harnesys/contracts';
import type { HostConfig } from '../../domain/machine/machine-config.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type {
  RepositoryWorktree,
  RepositoryWorktreeState,
} from '../../domain/source/repository-worktree.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
  MaterializationRevisionDecision,
  UpsertMaterializationInput,
} from '../../domain/source/source-materialization.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { InsertSourceInput, SourceRecord } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export const ORG = 'org-1';
export const HOST_LOCAL = 'host-local';
export const SRC = 'src-1';

export class FakeMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: HOST_LOCAL, name: 'local', listen: ':0', token: '' };
  }

  set(): void {
    throw new Error('not used');
  }
}

export class FakeMaterializations extends SourceMaterializationPort {
  constructor(private readonly localPath: string | null) {
    super();
  }

  async find(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<MaterializationRecord | null> {
    if (hostId !== HOST_LOCAL || this.localPath === null) {
      return null;
    }
    return {
      orgId,
      sourceId,
      hostId,
      origin: 'git' as MaterializationOrigin,
      localPath: this.localPath,
      pathKey: this.localPath,
      layoutVersion: 2,
      operationId: 'op-1',
      state: 'ready' as MaterializationState,
      lastError: null,
      revision: 1,
      updatedAt: '2026-10-22T00:00:00.000Z',
      lastConflictPaths: [],
      refreshRequired: false,
    };
  }

  async findByOperationId(): Promise<MaterializationRecord | null> {
    throw new Error('not used');
  }

  async listForSource(): Promise<MaterializationRecord[]> {
    throw new Error('not used');
  }

  async listForHost(): Promise<MaterializationRecord[]> {
    throw new Error('not used');
  }

  async upsert(_input: UpsertMaterializationInput): Promise<void> {
    throw new Error('not used');
  }

  async removeForSource(): Promise<void> {
    throw new Error('not used');
  }

  async findProjection(): Promise<MaterializationProjectionRecord | null> {
    throw new Error('not used');
  }

  async listProjectionsForSource(): Promise<MaterializationProjectionRecord[]> {
    throw new Error('not used');
  }

  async listProjectionsForHost(): Promise<MaterializationProjectionRecord[]> {
    throw new Error('not used');
  }

  async upsertProjection(): Promise<MaterializationRevisionDecision> {
    throw new Error('not used');
  }
}

export class FakeSources extends SourceRegistryPort {
  constructor(private readonly vcs: SourceVcs | null) {
    super();
  }

  async findById(_orgId: string, sourceId: string): Promise<SourceRecord> {
    return {
      id: sourceId,
      orgId: ORG,
      name: 'harnesys',
      description: 'monorepo',
      distribution: { kind: 'host-bound', hostId: HOST_LOCAL },
      uiVisibility: 'org',
      isDefault: false,
      vcs: this.vcs,
      availability: { hostIds: [HOST_LOCAL] },
      lspJson: null,
      fingerprintJson: null,
      createdAt: '2026-10-22T00:00:00.000Z',
      updatedAt: '2026-10-22T00:00:00.000Z',
    };
  }

  async list(): Promise<SourceRecord[]> {
    throw new Error('not used');
  }

  async findBySourceId(sourceId: string): Promise<SourceRecord | null> {
    return this.findById(ORG, sourceId);
  }

  async findDefaultSource(): Promise<SourceRecord | null> {
    throw new Error('not used');
  }

  async setDefaultSource(): Promise<void> {}

  async insert(_input: InsertSourceInput): Promise<void> {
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

export class FakeWorktrees extends RepositoryWorktreePort {
  constructor(private readonly branch: string | null) {
    super();
  }

  async findById(_orgId: string, _worktreeId: string): Promise<RepositoryWorktree | null> {
    if (this.branch === null) {
      return null;
    }
    return {
      id: 'wt-1',
      orgId: ORG,
      sourceId: SRC,
      hostId: HOST_LOCAL,
      branch: this.branch,
      path: '/org/src',
      pathKey: '/org/src',
      isPrimary: true,
      layoutVersion: 2,
      baseCommit: null,
      state: 'ready' as RepositoryWorktreeState,
      activeRunId: null,
      operationId: 'op-1',
      issueId: null,
      lastErrorCode: null,
      createdAt: '2026-10-22T00:00:00.000Z',
      updatedAt: '2026-10-22T00:00:00.000Z',
    };
  }

  async findByOperationId(): Promise<RepositoryWorktree | null> {
    throw new Error('not used');
  }
  async findByIdForCleanup(): Promise<RepositoryWorktree | null> {
    throw new Error('not used');
  }
  async findPrimary(): Promise<RepositoryWorktree | null> {
    throw new Error('not used');
  }
  async findActiveByBranch(): Promise<RepositoryWorktree | null> {
    throw new Error('not used');
  }
  async listCreating(): Promise<RepositoryWorktree[]> {
    throw new Error('not used');
  }
  async listForSource(): Promise<RepositoryWorktree[]> {
    throw new Error('not used');
  }
  async listForHost(): Promise<RepositoryWorktree[]> {
    throw new Error('not used');
  }
  async listForOrgHost(): Promise<RepositoryWorktree[]> {
    throw new Error('not used');
  }
  async listForIssue(): Promise<RepositoryWorktree[]> {
    throw new Error('not used');
  }
  async upsert(): Promise<RepositoryWorktree> {
    throw new Error('not used');
  }
  async setState(): Promise<void> {
    throw new Error('not used');
  }
  async setActiveRunId(): Promise<void> {
    throw new Error('not used');
  }
  async clearActiveRun(): Promise<void> {
    throw new Error('not used');
  }
  async remove(): Promise<void> {
    throw new Error('not used');
  }
}
