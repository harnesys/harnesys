import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitHeadCommit } from '../../domain/source/git-vcs.types.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface GetGitHeadMessageInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
}

@Injectable()
export class GetGitHeadMessageUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: GetGitHeadMessageInput): Promise<GitHeadCommit | null> {
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      return await this.git.headMessage(cwd);
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
