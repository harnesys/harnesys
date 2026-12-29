import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface PutGitHookInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  name: string;
  content?: string;
  enabled?: boolean;
}

@Injectable()
export class PutGitHookUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: PutGitHookInput): Promise<{ ok: true }> {
    const { cwd } = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      await this.git.putHook(cwd, input.name, {
        ...(input.content !== undefined ? { content: input.content } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      });
      return { ok: true };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
