import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface DeleteRemoteBranchInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  remote: string;
  branch: string;
}

@Injectable()
export class DeleteRemoteBranchUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: DeleteRemoteBranchInput): Promise<{ ok: true }> {
    const remote = input.remote.trim();
    const branch = input.branch.trim();
    if (!remote || !branch) {
      throw new SourcePathInvalidException('remote and branch are required');
    }
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      await this.git.deleteRemoteBranch(cwd, remote, branch);
      return { ok: true };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
