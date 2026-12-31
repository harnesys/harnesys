import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface RebaseGitBranchInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  onto: string;
}

@Injectable()
export class RebaseGitBranchUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: RebaseGitBranchInput): Promise<{ ok: true }> {
    const onto = input.onto.trim();
    if (!onto) {
      throw new SourcePathInvalidException('onto is required');
    }
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      await this.git.rebase(cwd, onto);
      return { ok: true };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
