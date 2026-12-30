import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import type { ExecutionProfileRecord } from '../../domain/execution-profile/execution-profile.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  type MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';

export const PROFILE: ExecutionProfileRecord = {
  id: 'prof-1',
  orgId: 'org-1',
  name: 'Standard',
  system: false,
  nodeIds: ['node-a', 'node-b'],
  isolation: 'host',
  dockerImage: null,
  sandboxPolicy: { mode: 'off' },
};

export const WORKTREE: RepositoryWorktree = {
  id: 'wt-1',
  orgId: 'org-1',
  sourceId: 'src-1',
  hostId: 'node-b',
  branch: 'issue/1',
  baseCommit: null,
  path: '/repo',
  pathKey: '/repo',
  isPrimary: false,
  layoutVersion: 2,
  state: 'ready',
  activeRunId: null,
  operationId: 'op-1',
  issueId: null,
  lastErrorCode: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

export class FakeProfiles extends ExecutionProfilePort {
  async list(): Promise<[]> {
    return [];
  }

  async findById(_orgId: string, profileId: string): Promise<ExecutionProfileRecord | undefined> {
    return profileId === PROFILE.id ? PROFILE : undefined;
  }

  async findByName(): Promise<undefined> {
    return undefined;
  }

  async insert(): Promise<never> {
    throw new Error('not used');
  }

  async update(): Promise<never> {
    throw new Error('not used');
  }

  async setNodes(): Promise<never> {
    throw new Error('not used');
  }

  async removeNodeFromAll(): Promise<void> {}

  async getDefault(): Promise<string | undefined> {
    return PROFILE.id;
  }

  async setDefault(): Promise<void> {}

  async getDefaultHostSandboxMode(): Promise<'off'> {
    return 'off';
  }

  async setDefaultHostSandboxMode(): Promise<void> {}

  async delete(): Promise<void> {}

  async ensureLocalDefault(): Promise<never> {
    throw new Error('not used');
  }

  async countUsage(): Promise<never> {
    throw new Error('not used');
  }
}

export class FakeClaims extends EventClaimPort {
  async grant(): Promise<never> {
    throw new Error('not used');
  }

  async findByRun(): Promise<null> {
    return null;
  }

  async findActiveByNode(): Promise<[]> {
    return [];
  }

  async countActiveByNode(): Promise<number> {
    return 0;
  }

  async renew(): Promise<boolean> {
    return false;
  }

  async markDone(): Promise<boolean> {
    return false;
  }

  async findExpired(): Promise<[]> {
    return [];
  }

  async releaseExpired(): Promise<number> {
    return 0;
  }
}

export class FakeWorktrees extends RepositoryWorktreePort {
  async findById(_orgId: string, worktreeId: string): Promise<RepositoryWorktree | null> {
    return worktreeId === WORKTREE.id ? WORKTREE : null;
  }

  async findByIdForCleanup(): Promise<null> {
    return null;
  }

  async findPrimary(): Promise<null> {
    return null;
  }

  async findByOperationId(): Promise<null> {
    return null;
  }

  async findActiveByBranch(): Promise<null> {
    return null;
  }

  async listCreating(): Promise<[]> {
    return [];
  }

  async listForSource(): Promise<[]> {
    return [];
  }

  async listForHost(): Promise<[]> {
    return [];
  }

  async listForOrgHost(): Promise<[]> {
    return [];
  }

  async listForIssue(): Promise<[]> {
    return [];
  }

  async upsert(): Promise<never> {
    throw new Error('not used');
  }

  async setState(): Promise<never> {
    throw new Error('not used');
  }

  async setActiveRunId(): Promise<never> {
    throw new Error('not used');
  }

  async clearActiveRun(): Promise<never> {
    throw new Error('not used');
  }

  async remove(): Promise<never> {
    throw new Error('not used');
  }
}

export class FakeMaterializations extends SourceMaterializationPort {
  constructor(private readonly records: MaterializationRecord[]) {
    super();
  }

  async find(): Promise<null> {
    return null;
  }

  async findByOperationId(): Promise<null> {
    return null;
  }

  async listForSource(): Promise<MaterializationRecord[]> {
    return this.records;
  }

  async listForHost(): Promise<MaterializationRecord[]> {
    return [];
  }

  async upsert(): Promise<never> {
    throw new Error('not used');
  }

  async removeForSource(): Promise<never> {
    throw new Error('not used');
  }

  async findProjection(): Promise<null> {
    return null;
  }

  async listProjectionsForSource(): Promise<[]> {
    return [];
  }

  async listProjectionsForHost(): Promise<[]> {
    return [];
  }

  async upsertProjection(): Promise<never> {
    throw new Error('not used');
  }
}
