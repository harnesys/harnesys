import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitHookContent } from '../../domain/source/git-vcs.types.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface GetGitHookInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  name: string;
}

@Injectable()
export class GetGitHookUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: GetGitHookInput): Promise<GitHookContent> {
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      return await this.git.getHook(cwd, input.name);
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
