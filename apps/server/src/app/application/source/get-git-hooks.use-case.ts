import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitHooksState } from '../../domain/source/git-vcs.types.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface GetGitHooksInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
}

@Injectable()
export class GetGitHooksUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: GetGitHooksInput): Promise<GitHooksState> {
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      return await this.git.getHooks(cwd);
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
