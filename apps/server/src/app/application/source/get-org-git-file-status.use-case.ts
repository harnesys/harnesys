import { Injectable } from '@harnesys/brix';
import type { GitOrgFileStatus } from '@harnesys/studio-shared';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';

export interface GetOrgGitFileStatusInput {
  orgId: string;
}

@Injectable()
export class GetOrgGitFileStatusUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly resolver: GitWorktreeResolver,
    private readonly machineConfig: MachineConfigPort,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: GetOrgGitFileStatusInput): Promise<GitOrgFileStatus[]> {
    const hostId = this.machineConfig.get().id;
    const records = (await this.sources.list(input.orgId)).filter((record) => hasGitVcs(record));
    const statuses = await Promise.all(
      records.map((record) => this.fileStatusOne(input.orgId, record.id, hostId)),
    );
    return statuses;
  }

  private async fileStatusOne(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<GitOrgFileStatus> {
    const primary = await this.worktrees.findPrimary(orgId, sourceId, hostId);
    if (!primary) {
      return { sourceId, map: {}, stagedPaths: [], unstagedPaths: [] };
    }
    try {
      const { cwd } = await this.resolver.resolve(orgId, sourceId, {
        hostId,
        worktreeId: primary.id,
      });
      const { map, stagedPaths, unstagedPaths } = await this.git.getFileStatus(cwd);
      return { sourceId, map, stagedPaths, unstagedPaths };
    } catch {
      return { sourceId, map: {}, stagedPaths: [], unstagedPaths: [] };
    }
  }
}
