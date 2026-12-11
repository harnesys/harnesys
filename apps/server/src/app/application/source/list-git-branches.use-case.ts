import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';

export interface ListGitBranchesInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId?: string;
}

export interface ListGitBranchesResult {
  branches: string[];
  activeBranch: string;
}

@Injectable()
export class ListGitBranchesUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly driver: SourceDriverPort,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: ListGitBranchesInput): Promise<ListGitBranchesResult> {
    const resolved = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      ...(input.worktreeId ? { worktreeId: input.worktreeId } : {}),
    });
    const branches =
      (await this.driver.listLocalBranches?.(resolved.repoPath)) ??
      (await this.git.listBranches(resolved.cwd)).local.map((entry) => entry.name);
    return {
      branches,
      activeBranch: resolved.worktree.branch,
    };
  }
}
