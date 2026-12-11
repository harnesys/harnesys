import { Injectable } from '@harnesys/brix';
import type { WorktreePreviewResponse } from '@harnesys/contracts';
import {
  SourceDriverMismatchException,
  SourceNotFoundException,
} from '../../domain/source/source.error.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { worktreePathFor } from '../../domain/source/source-path.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';
import { resolveReadySourcePath } from './resolve-git-worktree.ts';

export interface PreviewRepositoryWorktreeInput {
  orgId: string;
  sourceId: string;
  hostId: string;
  branch: string;
}

@Injectable()
export class PreviewRepositoryWorktreeUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly registry: SourcePathRegistryPort,
  ) {}

  async execute(input: PreviewRepositoryWorktreeInput): Promise<WorktreePreviewResponse> {
    const source = await this.sources.findById(input.orgId, input.sourceId);
    if (!source) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (!hasGitVcs(source)) {
      throw new SourceDriverMismatchException(input.sourceId, 'git', 'no-vcs');
    }
    const sourcePath = await resolveReadySourcePath({
      materializations: this.materializations,
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
    });
    const path = worktreePathFor({ sourcePath, branch: input.branch.trim() });
    await this.registry.assertAvailable(input.orgId, input.hostId, path);
    return { path };
  }
}
