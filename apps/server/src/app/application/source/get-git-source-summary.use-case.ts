import { access } from 'node:fs/promises';
import { Injectable } from '@harnesys/brix';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { type GitSourceSummary } from './git-summary.util.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';

export interface GetGitSourceSummaryInput {
  orgId: string;
  sourceId: string;
}

@Injectable()
export class GetGitSourceSummaryUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly resolver: GitWorktreeResolver,
    private readonly machineConfig: MachineConfigPort,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: GetGitSourceSummaryInput): Promise<GitSourceSummary> {
    const record = await this.sources.findById(input.orgId, input.sourceId);
    if (!record || !hasGitVcs(record)) {
      return { sourceId: input.sourceId, isGit: false };
    }
    const hostId = this.machineConfig.get().id;
    const primary = await this.worktrees.findPrimary(input.orgId, input.sourceId, hostId);
    if (!primary) {
      return { sourceId: input.sourceId, isGit: false, skipped: 'not-materialized' };
    }
    let cwd: string;
    try {
      ({ cwd } = await this.resolver.resolve(input.orgId, input.sourceId, {
        hostId,
        worktreeId: primary.id,
      }));
    } catch {
      return { sourceId: input.sourceId, isGit: false, skipped: 'git-error' };
    }
    const exists = await access(cwd).then(
      () => true,
      () => false,
    );
    if (!exists) {
      return { sourceId: input.sourceId, isGit: false, skipped: 'not-materialized' };
    }
    try {
      const meta = await this.git.getSummaryMeta(cwd);
      if (!meta) {
        return { sourceId: input.sourceId, isGit: false };
      }
      return {
        sourceId: input.sourceId,
        isGit: true,
        branch: meta.branch ?? undefined,
        head: meta.head ?? undefined,
        ahead: meta.ahead,
        behind: meta.behind,
        remote: meta.remote,
      };
    } catch {
      return { sourceId: input.sourceId, isGit: false, skipped: 'git-error' };
    }
  }
}
