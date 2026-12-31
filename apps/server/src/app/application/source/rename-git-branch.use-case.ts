import { Injectable } from '@harnesys/brix';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

export interface RenameGitBranchInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  oldName: string;
  newName: string;
}

export interface RenameGitBranchResult {
  ok: true;
}

@Injectable()
export class RenameGitBranchUseCase {
  constructor(
    private readonly worktrees: GitWorktreeResolver,
    private readonly git: GitVcsPort,
    private readonly worktreeRows: RepositoryWorktreePort,
  ) {}

  async execute(input: RenameGitBranchInput): Promise<RenameGitBranchResult> {
    const resolved = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      await this.git.renameBranch(resolved.cwd, input.oldName, input.newName);
    } catch (err) {
      return mapGitVcsError(err);
    }
    const rows = await this.worktreeRows.listForHost(
      input.orgId,
      input.sourceId,
      resolved.worktree.hostId,
    );
    const now = new Date().toISOString();
    for (const row of rows) {
      if (row.branch !== input.oldName) {
        continue;
      }
      await this.worktreeRows.upsert({
        id: row.id,
        orgId: row.orgId,
        sourceId: row.sourceId,
        hostId: row.hostId,
        branch: input.newName,
        baseCommit: row.baseCommit,
        path: row.path,
        pathKey: row.pathKey,
        isPrimary: row.isPrimary,
        layoutVersion: 2,
        state: row.state,
        activeRunId: row.activeRunId,
        operationId: row.operationId,
        issueId: row.issueId,
        lastErrorCode: row.lastErrorCode,
        createdAt: row.createdAt,
        updatedAt: now,
      });
    }
    return { ok: true };
  }
}
