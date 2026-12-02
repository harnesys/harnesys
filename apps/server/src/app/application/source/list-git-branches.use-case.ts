import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';

export interface ListGitBranchesInput {
  orgId: string;
  sourceId: string;
  hostId: string;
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
    });
    if (resolved.kind === 'inplace') {
      const listed = await this.git.listBranches(resolved.cwd);
      const current = listed.local.find((b) => b.current)?.name ?? '';
      return {
        branches: listed.local.map((b) => b.name),
        activeBranch: current,
      };
    }
    const list = this.driver.listLocalBranches;
    const branches = list ? await list.call(this.driver, resolved.config.layout) : [];
    return {
      branches,
      activeBranch: resolved.config.activeBranch,
    };
  }
}
