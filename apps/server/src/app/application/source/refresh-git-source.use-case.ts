import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import {
  SourceCapabilityUnavailableException,
  SourceDriverMismatchException,
  SourceMaterializationAbsentException,
  SourceNotFoundException,
  SourcePathInvalidException,
} from '../../domain/source/source.error.ts';
import {
  sourceCapabilities,
  sourceCapabilityRemedy,
} from '../../domain/source/source-capabilities.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { refreshSourceVcs, type SourceVcsRefresherDeps } from './refresh-source-vcs.ts';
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
    private readonly layout: HostFsLayoutPort,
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
    if (materialization.origin !== 'managed') {
      // Attached local repo: the managed bare/machine layout does not apply here.
      // Re-probe VCS metadata in place and leave the user's working tree untouched.
      const localPath = materialization.localPath ?? '';
      if (!localPath) {
        throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
      }
      await refreshSourceVcs(this.deps(), input.orgId, input.sourceId);
      return this.sourceView.toPublicSource(
        (await this.sources.findById(input.orgId, input.sourceId)) ?? row,
      );
    }
    const gitLayout = {
      bareRepoPath: this.layout.orgSourceDir(input.orgId, input.sourceId),
      worktreesRoot: this.layout.sourceWorktreesDir(input.orgId, input.sourceId),
    };
    const worktreeId =
      input.worktreeId?.trim() ||
      (materialization.localPath ? basenameId(materialization.localPath) : '');
    if (!worktreeId) {
      throw new SourcePathInvalidException('worktreeId is required');
    }
    const activeBranch = row.vcs?.defaultBranch?.trim() || 'main';
    await this.driver.refresh(gitLayout, worktreeId, activeBranch);
    const contentRoot = this.driver.resolveContentRoot(gitLayout, worktreeId);
    const updatedAt = new Date().toISOString();
    await this.materializations.upsert({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      origin: 'managed',
      localPath: contentRoot,
      state: 'ready',
      revision: materialization.revision + 1,
      updatedAt,
    });
    return this.sourceView.toPublicSource(row, updatedAt);
  }

  private async assertGitCapability(
    orgId: string,
    source: SourceRecord,
    localHostId: string,
  ): Promise<void> {
    const capabilities = sourceCapabilities(source.distribution, { localHostId });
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

  private deps(): SourceVcsRefresherDeps {
    return {
      sources: this.sources,
      materializations: this.materializations,
      git: this.git,
      localHostId: this.machineConfig.get().id,
    };
  }
}

function basenameId(path: string): string {
  const parts = path.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}
