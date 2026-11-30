import { Injectable } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourceCapabilityUnavailableException } from '../../domain/source/source.error.ts';
import {
  sourceCapabilities,
  sourceCapabilityRemedy,
} from '../../domain/source/source-capabilities.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { type ResolvedGitWorktree, resolveGitWorktree } from './resolve-git-worktree.ts';

@Injectable()
export class GitWorktreeResolver {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
  ) {}

  resolve(
    orgId: string,
    sourceId: string,
    options?: { hostId?: string; worktreeId?: string },
  ): ResolvedGitWorktree {
    this.assertGitCapability(orgId, sourceId);
    const hostId = options?.hostId?.trim() || this.machineConfig.get().id;
    return resolveGitWorktree(
      {
        sources: this.sources,
        materializations: this.materializations,
        layout: this.layout,
        hostId,
      },
      orgId,
      sourceId,
      { worktreeId: options?.worktreeId },
    );
  }

  private assertGitCapability(orgId: string, sourceId: string): void {
    const source = this.sources.findById(orgId, sourceId);
    if (source === null) {
      return;
    }
    const capabilities = sourceCapabilities(source.distribution, {
      localHostId: this.machineConfig.get().id,
    });
    if (capabilities.git) {
      return;
    }
    const name =
      source.distribution.kind === 'ssh'
        ? (this.connections.findById(orgId, source.distribution.connectionId)?.name ?? null)
        : null;
    throw new SourceCapabilityUnavailableException(
      sourceId,
      'git',
      sourceCapabilityRemedy(source.distribution, 'git', name),
    );
  }
}
