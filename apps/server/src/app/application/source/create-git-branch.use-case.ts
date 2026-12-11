import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface CreateGitBranchInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  name: string;
  from?: string;
}

export interface CreateGitBranchResult {
  ok: true;
  source?: Source;
}

@Injectable()
export class CreateGitBranchUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly driver: SourceDriverPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: CreateGitBranchInput): Promise<CreateGitBranchResult> {
    const name = input.name.trim();
    if (!name) {
      throw new SourcePathInvalidException('branch name is required');
    }
    const resolved = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      await this.driver.createBranch({
        repoPath: resolved.repoPath,
        name,
        ...(input.from ? { from: input.from } : {}),
      });
      return {
        ok: true,
        source: this.sourceView.toPublicSource(resolved.record, new Date().toISOString()),
      };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
