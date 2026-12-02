import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { SourcePathInvalidException } from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { GitWorktreeResolver } from './git-worktree-resolver.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface CreateGitBranchInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  worktreeId: string;
  name: string;
  checkout?: boolean;
  from?: string;
}

export interface CreateGitBranchResult {
  ok: true;
  source?: Source;
}

@Injectable()
export class CreateGitBranchUseCase {
  constructor(
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: GitWorktreeResolver,
    private readonly driver: SourceDriverPort,
    private readonly git: GitVcsPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: CreateGitBranchInput): Promise<CreateGitBranchResult> {
    const name = input.name.trim();
    if (!name) {
      throw new SourcePathInvalidException('branch name is required');
    }
    const checkout = input.checkout !== false;
    const from = input.from?.trim() || undefined;
    const resolved = await this.worktrees.resolve(input.orgId, input.sourceId, {
      hostId: input.hostId,
      worktreeId: input.worktreeId,
    });
    try {
      if (resolved.kind === 'inplace') {
        await this.git.createBranch(resolved.cwd, name, checkout, from);
        return {
          ok: true,
          source: this.sourceView.toPublicSource(resolved.record, new Date().toISOString()),
        };
      }
      const created = await this.driver.createBranch(
        resolved.config.layout,
        resolved.config.worktreeId,
        {
          name,
          checkout,
          from,
        },
      );
      if (!created) {
        return { ok: true };
      }
      const existing = await this.materializations.find(input.orgId, input.sourceId, input.hostId);
      const updatedAt = new Date().toISOString();
      await this.materializations.upsert({
        orgId: input.orgId,
        sourceId: input.sourceId,
        hostId: input.hostId,
        origin: 'managed',
        localPath: created.contentRoot,
        state: 'ready',
        revision: (existing?.revision ?? 0) + 1,
        updatedAt,
      });
      return {
        ok: true,
        source: this.sourceView.toPublicSource(resolved.record, updatedAt),
      };
    } catch (err) {
      return mapGitVcsError(err);
    }
  }
}
