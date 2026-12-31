import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface DeleteGitTagInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  tag: string;
}

@Injectable()
export class DeleteGitTagUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: DeleteGitTagInput): Promise<{ ok: true }> {
    const tag = input.tag.trim();
    if (!tag) {
      throw new SourcePathInvalidException('tag is required');
    }
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      await this.git.deleteTag(cwd, tag);
      return { ok: true };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
