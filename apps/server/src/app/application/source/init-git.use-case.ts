import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  LegacyLayoutUnsupportedException,
  SourceDetachedHeadException,
  SourceMaterializationAbsentException,
  SourceNotFoundException,
  SourcePathInvalidException,
} from '../../domain/source/source.error.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';
import { refreshSourceVcs } from './refresh-source-vcs.ts';

export interface InitGitInput {
  orgId: string;
  sourceId: string;
  hostId: string;
}

export interface InitGitResult {
  ok: true;
}

@Injectable()
export class InitGitUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly git: GitVcsPort,
  ) {}

  async execute(input: InitGitInput): Promise<InitGitResult> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    const localHostId = this.machineConfig.get().id;
    if (row.distribution.kind !== 'host-bound' || row.distribution.hostId !== input.hostId) {
      throw new SourcePathInvalidException('init is only supported on the origin host');
    }
    if (input.hostId !== localHostId) {
      throw new SourcePathInvalidException('init is only supported on the local host');
    }
    const mat = await this.materializations.find(input.orgId, input.sourceId, input.hostId);
    if (mat && mat.layoutVersion < 2) {
      throw new LegacyLayoutUnsupportedException(input.sourceId);
    }
    if (mat?.state !== 'ready' || mat.localPath === null) {
      throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
    }
    try {
      await this.git.init(mat.localPath);
    } catch (err) {
      return mapGitVcsError(err);
    }
    const probe = await this.git.probe(mat.localPath).catch(() => null);
    if (!probe?.isGit || !probe.defaultBranch) {
      throw new SourceDetachedHeadException(input.sourceId);
    }
    const observation = await this.driver.observeWorktree(mat.localPath).catch(() => null);
    await this.sources.updateVcs(input.orgId, input.sourceId, {
      engine: 'git',
      remoteUrl: null,
      credRef: null,
      defaultBranch: probe.defaultBranch,
    });
    await this.ensurePrimary({
      orgId: input.orgId,
      sourceId: input.sourceId,
      hostId: input.hostId,
      path: mat.localPath,
      branch: probe.defaultBranch,
      baseCommit: observation?.head ?? null,
    });
    await refreshSourceVcs(
      {
        sources: this.sources,
        materializations: this.materializations,
        git: this.git,
        localHostId,
      },
      input.orgId,
      input.sourceId,
    );
    return { ok: true };
  }

  private async ensurePrimary(params: {
    orgId: string;
    sourceId: string;
    hostId: string;
    path: string;
    branch: string;
    baseCommit: string | null;
  }): Promise<void> {
    const { orgId, sourceId, hostId, path, branch, baseCommit } = params;
    const primary = await this.worktrees.findPrimary(orgId, sourceId, hostId);
    const now = new Date().toISOString();
    await this.worktrees.upsert({
      id: primary?.id ?? randomUUID(),
      orgId,
      sourceId,
      hostId,
      branch,
      baseCommit,
      path,
      pathKey: sourcePathKey(path),
      isPrimary: true,
      layoutVersion: 2,
      state: 'ready',
      activeRunId: null,
      operationId: primary?.operationId ?? randomUUID(),
      issueId: null,
      lastErrorCode: null,
      createdAt: primary?.createdAt ?? now,
      updatedAt: now,
    });
  }
}
