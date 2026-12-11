import { Injectable } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceCapabilityUnavailableException } from '../../domain/source/source.error.ts';
import {
  sourceCapabilities,
  sourceCapabilityRemedy,
} from '../../domain/source/source-capabilities.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { type ResolvedGitWorktree, resolveGitWorktree } from './resolve-git-worktree.ts';

@Injectable()
export class GitWorktreeResolver {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly driver: SourceDriverPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
  ) {}

  async resolve(
    orgId: string,
    sourceId: string,
    options?: { hostId?: string; worktreeId?: string },
  ): Promise<ResolvedGitWorktree> {
    await this.assertGitCapability(orgId, sourceId);
    const hostId = options?.hostId?.trim() || this.machineConfig.get().id;
    return await resolveGitWorktree(
      {
        sources: this.sources,
        materializations: this.materializations,
        worktrees: this.worktrees,
        driver: this.driver,
        isLocalHost: hostId === this.machineConfig.get().id,
      },
      orgId,
      sourceId,
      {
        hostId,
        ...(options?.worktreeId ? { worktreeId: options.worktreeId } : {}),
      },
    );
  }

  private async assertGitCapability(orgId: string, sourceId: string): Promise<void> {
    const source = await this.sources.findById(orgId, sourceId);
    if (source === null) {
      return;
    }
    const capabilities = sourceCapabilities(source.distribution, {
      localHostId: this.machineConfig.get().id,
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
      sourceId,
      'git',
      sourceCapabilityRemedy(source.distribution, 'git', name),
    );
  }
}
