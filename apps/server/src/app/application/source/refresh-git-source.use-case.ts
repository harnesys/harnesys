import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  SourceCapabilityUnavailableException,
  SourceDriverMismatchException,
  SourceMaterializationAbsentException,
  SourceNotFoundException,
  SourcePathInvalidException,
  SourcePrimaryWorktreeMissingException,
} from '../../domain/source/source.error.ts';
import {
  sourceCapabilities,
  sourceCapabilityRemedy,
} from '../../domain/source/source-capabilities.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface RefreshGitSourceInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId?: string;
}

@Injectable()
export class RefreshGitSourceUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly git: GitVcsPort,
    private readonly driver: SourceDriverPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: RefreshGitSourceInput): Promise<Source> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    const localHostId = this.machineConfig.get().id;
    await this.assertGitCapability(input.orgId, row, localHostId);
    if (!hasGitVcs(row)) {
      throw new SourceDriverMismatchException(input.sourceId, 'git', 'no-vcs');
    }
    if (input.hostId !== localHostId) {
      throw new SourcePathInvalidException(
        'git refresh on a remote host must use SOURCE_REFRESH prepare flow',
      );
    }
    const materialization = await this.materializations.find(
      input.orgId,
      input.sourceId,
      input.hostId,
    );
    if (!materialization || materialization.state === 'absent') {
      throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
    }
    if (materialization.layoutVersion < 2 || !materialization.localPath) {
      throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
    }
    const repoPath = materialization.localPath;
    const requested = input.worktreeId?.trim();
    const worktree = requested
      ? await this.worktrees.findById(input.orgId, requested)
      : await this.worktrees.findPrimary(input.orgId, input.sourceId, input.hostId);
    if (!worktree) {
      throw new SourcePrimaryWorktreeMissingException(input.sourceId, input.hostId);
    }
    if (
      worktree.sourceId !== input.sourceId ||
      worktree.hostId !== input.hostId ||
      worktree.layoutVersion < 2 ||
      worktree.state !== 'ready'
    ) {
      throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
    }
    await this.driver.refresh({
      repoPath,
      worktreePath: worktree.path,
      branch: worktree.branch,
    });
    const updatedAt = new Date().toISOString();
    await this.materializations.upsert({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      origin: materialization.origin,
      localPath: repoPath,
      pathKey: materialization.pathKey ?? sourcePathKey(repoPath),
      layoutVersion: 2,
      operationId: materialization.operationId ?? worktree.operationId,
      state: 'ready',
      revision: materialization.revision + 1,
      updatedAt,
      lastError: null,
      lastConflictPaths: materialization.lastConflictPaths,
      refreshRequired: false,
    });
    return this.sourceView.toPublicSource(row, updatedAt, {
      path: repoPath,
      pathKind: 'local',
    });
  }

  private async assertGitCapability(
    orgId: string,
    source: SourceRecord,
    localHostId: string,
  ): Promise<void> {
    const capabilities = sourceCapabilities(source.distribution, {
      localHostId,
      vcs: source.vcs,
    });
    if (capabilities.git) {
      return;
    }
    const name =
      source.distribution.kind === 'ssh'
        ? ((await this.connections.findById(orgId, source.distribution.connectionId))?.name ?? null)
        : null;
    throw new SourceCapabilityUnavailableException(
      source.id,
      'git',
      sourceCapabilityRemedy(source.distribution, 'git', name),
    );
  }
}
