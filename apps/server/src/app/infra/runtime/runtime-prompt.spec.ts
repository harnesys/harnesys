import { describe, expect, test } from 'bun:test';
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
import { runRuntimePromptInfo } from './runtime-prompt.ts';

const ORG = 'org-1';
const HOST_LOCAL = 'host-local';
const SRC = 'src-1';

class FakeMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: HOST_LOCAL, name: 'local', listen: ':0', token: '' };
  }

  set(): void {
    throw new Error('not used');
  }
}

class FakeMaterializations extends SourceMaterializationPort {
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
      state: 'ready' as MaterializationState,
      lastError: null,
      revision: 1,
      updatedAt: '2026-10-22T00:00:00.000Z',
      lastConflictPaths: [],
      refreshRequired: false,
    };
  }

  async listForSource(): Promise<MaterializationRecord[]> {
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

  async upsertProjection(): Promise<MaterializationRevisionDecision> {
    throw new Error('not used');
  }
}

class FakeSources extends SourceRegistryPort {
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
      managed: false,
      vcs: this.vcs,
      availability: { hostIds: [HOST_LOCAL] },
      lspJson: null,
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

  async findManagedWorkspace(): Promise<SourceRecord | null> {
    throw new Error('not used');
  }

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

  async remove(): Promise<void> {
    throw new Error('not used');
  }
}

class FakeWorktrees extends RepositoryWorktreePort {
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
const REMOTE_VCS: SourceVcs = {
  engine: 'git',
  remoteUrl: 'https://github.com/org/repo',
  credRef: null,
  defaultBranch: 'main',
};
function prepared(
  preparedHost: string,
  activeWorktree?: { worktreeId: string; sourceId: string; root: string },
) {
  return {
    agent: { id: 'agent-1', sharedSourceIds: [SRC] },
    runtime: {
      hostId: preparedHost,
      primaryDirectory: '/org/thread',
      primaryKind: 'thread' as const,
      threadDir: '/org/thread',
      ...(activeWorktree ? { activeWorktree } : {}),
    },
  };
}
function sourcePrepared(kind: 'git' | 'folder') {
  return {
    agent: { id: 'agent-1', sharedSourceIds: [SRC] },
    runtime: {
      hostId: HOST_LOCAL,
      primaryDirectory: '/shared/harnesys',
      primaryKind: 'source' as const,
      threadDir: '/org/thread',
      primarySource: { sourceId: SRC, name: 'harnesys', kind },
    },
  };
}

describe('runRuntimePromptInfo', () => {
  test('includes shared source only when materialized on the current host', async () => {
    const onHost = await runRuntimePromptInfo(
      {
        orgId: ORG,
        machineConfig: new FakeMachineConfig(),
        sources: new FakeSources(null),
        materializations: new FakeMaterializations('/shared/harnesys'),
      },
      prepared(HOST_LOCAL),
      undefined,
    );
    expect(onHost.sharedSources).toEqual([
      {
        name: 'harnesys',
        path: '/shared/harnesys',
        description: 'monorepo',
        indexState: 'not-indexed',
      },
    ]);

    const notOnHost = await runRuntimePromptInfo(
      {
        orgId: ORG,
        machineConfig: new FakeMachineConfig(),
        sources: new FakeSources(null),
        materializations: new FakeMaterializations(null),
      },
      prepared(HOST_LOCAL),
      undefined,
    );
    expect(notOnHost.sharedSources).toEqual([]);
  });

  test('container isolation yields container environment, host isolation yields host', async () => {
    const deps = {
      orgId: ORG,
      machineConfig: new FakeMachineConfig(),
      sources: new FakeSources(null),
      materializations: new FakeMaterializations(null),
    };
    const container = await runRuntimePromptInfo(deps, prepared(HOST_LOCAL), {
      anchor: { kind: 'source', sourceId: SRC },
      cwd: 'thread',
      provenance: 'run',
      isolation: { mode: 'container', image: 'workspace:latest' },
    });
    expect(container.environment).toBe('container');
    const host = await runRuntimePromptInfo(deps, prepared(HOST_LOCAL), undefined);
    expect(host.environment).toBe('host');
  });

  test('active worktree renders worktree block with repository and branch', async () => {
    const info = await runRuntimePromptInfo(
      {
        orgId: ORG,
        machineConfig: new FakeMachineConfig(),
        sources: new FakeSources(REMOTE_VCS),
        materializations: new FakeMaterializations(null),
        worktrees: new FakeWorktrees('feat/x'),
      },
      prepared(HOST_LOCAL, {
        worktreeId: 'wt-1',
        sourceId: SRC,
        root: '/worktrees/repo-feat-x',
      }),
      undefined,
    );
    expect(info.worktree).toEqual({
      repository: 'https://github.com/org/repo',
      branch: 'feat/x',
      path: '/worktrees/repo-feat-x',
    });
  });

  test('source primary fills the prompt source with kind and bound branch for git', async () => {
    const base = {
      orgId: ORG,
      machineConfig: new FakeMachineConfig(),
      materializations: new FakeMaterializations(null),
    };
    const gitDeps = { ...base, sources: new FakeSources(REMOTE_VCS) };
    const git = await runRuntimePromptInfo(gitDeps, sourcePrepared('git'), {
      anchor: { kind: 'source', sourceId: SRC },
      cwd: 'anchor',
      branch: 'feat/x',
      provenance: 'run',
    });
    expect(git.primarySource).toEqual({ name: 'harnesys', kind: 'git', branch: 'feat/x' });
    const unbound = await runRuntimePromptInfo(gitDeps, sourcePrepared('git'), undefined);
    expect(unbound.primarySource).toEqual({ name: 'harnesys', kind: 'git' });
    const folder = await runRuntimePromptInfo(
      { ...base, sources: new FakeSources(null) },
      sourcePrepared('folder'),
      undefined,
    );
    expect(folder.primarySource).toEqual({ name: 'harnesys', kind: 'folder' });
    expect(folder.worktree).toBeUndefined();
  });
});
