import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { GitHooksMode } from '../../domain/source/git-vcs.types.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface SetGitHooksConfigInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  mode: GitHooksMode;
  path?: string;
}

@Injectable()
export class SetGitHooksConfigUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: SetGitHooksConfigInput): Promise<{ ok: true }> {
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      await this.git.setHooksConfig(cwd, {
        mode: input.mode,
        ...(input.path !== undefined ? { path: input.path } : {}),
      });
      return { ok: true };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
