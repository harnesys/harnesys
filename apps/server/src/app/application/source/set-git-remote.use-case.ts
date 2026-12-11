import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  SourceNotFoundException,
  SourcePrimaryWorktreeMissingException,
} from '../../domain/source/source.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface SetGitRemoteInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  url: string;
  credRef?: string;
}

@Injectable()
export class SetGitRemoteUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly git: GitVcsPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: SetGitRemoteInput): Promise<Source> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    const primary = await this.worktrees.findPrimary(input.orgId, input.sourceId, input.hostId);
    if (!primary) {
      throw new SourcePrimaryWorktreeMissingException(input.sourceId, input.hostId);
    }
    try {
      await this.git.setRemote(primary.path, 'origin', input.url);
    } catch (err) {
      return mapGitVcsError(err);
    }
    const vcs = {
      engine: 'git' as const,
      remoteUrl: input.url,
      credRef: input.credRef ?? row.vcs?.credRef ?? null,
      defaultBranch: row.vcs?.defaultBranch ?? null,
    };
    await this.sources.updateVcs(input.orgId, input.sourceId, vcs);
    return this.sourceView.toPublicSource({ ...row, vcs }, new Date().toISOString(), {
      path: primary.path,
      pathKind: 'local',
    });
  }
}
