import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface DeleteGitBranchInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  branch: string;
}

@Injectable()
export class DeleteGitBranchUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly driver: SourceDriverPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: DeleteGitBranchInput): Promise<Source> {
    const branch = input.branch.trim();
    if (!branch) {
      throw new SourcePathInvalidException('branch is required');
    }
    const resolved = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
    });
    try {
      await this.driver.deleteLocalBranch({ repoPath: resolved.repoPath, branch });
    } catch (err) {
      return mapGitVcsError(err);
    }
    return this.sourceView.toPublicSource(resolved.record, new Date().toISOString());
  }
}
