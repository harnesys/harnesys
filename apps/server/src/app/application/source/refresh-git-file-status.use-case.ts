import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitFileStatusResponse } from '../../domain/source/git-vcs.types.ts';
import { SourceNotFoundException } from '../../domain/source/source.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface RefreshGitFileStatusInput {
  orgId: string;
  sourceId: string;
  changedPaths: string[];
}

@Injectable()
export class RefreshGitFileStatusUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: RefreshGitFileStatusInput): Promise<GitFileStatusResponse | null> {
    const record = await this.sources.findById(input.orgId, input.sourceId);
    if (!record) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (!hasGitVcs(record)) {
      return null;
    }
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId);
    try {
      return await this.git.refreshFileStatus(cwd, input.changedPaths);
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
