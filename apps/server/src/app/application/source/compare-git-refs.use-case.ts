import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitCompareResponse } from '../../domain/source/git-vcs.types.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface CompareGitRefsInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  ref: string;
  against?: string;
}

@Injectable()
export class CompareGitRefsUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: CompareGitRefsInput): Promise<GitCompareResponse> {
    const ref = input.ref.trim();
    if (!ref) {
      throw new SourcePathInvalidException('ref is required');
    }
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      return await this.git.compare(cwd, ref, input.against?.trim() || undefined);
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
