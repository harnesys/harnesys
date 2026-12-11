import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  LegacyLayoutUnsupportedException,
  SourceDriverMismatchException,
  SourceHostMismatchException,
  SourceMaterializationAbsentException,
  SourceNotFoundException,
  SourcePrimaryWorktreeMissingException,
  WorktreeNotFoundException,
  WorktreeSourceNotReadyException,
} from '../../domain/source/source.error.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hasGitVcs } from '../../domain/source/vcs-capability.ts';

export interface ResolvedGitWorktree {
  kind: 'inplace' | 'standalone';
  cwd: string;
  repoPath: string;
  record: SourceRecord;
  worktree: RepositoryWorktree;
}

export interface ResolveGitWorktreeDeps {
  sources: SourceRegistryPort;
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  driver: SourceDriverPort;
  isLocalHost: boolean;
}

export interface ResolveGitWorktreeOptions {
  hostId: string;
  worktreeId?: string;
}

export async function resolveGitWorktree(
  deps: ResolveGitWorktreeDeps,
  orgId: string,
  sourceId: string,
  options: ResolveGitWorktreeOptions,
): Promise<ResolvedGitWorktree> {
  const record = await deps.sources.findById(orgId, sourceId);
  if (!record) {
    throw new SourceNotFoundException(sourceId);
  }
  if (!hasGitVcs(record)) {
    throw new SourceDriverMismatchException(sourceId, 'git', 'no-vcs');
  }
  const row = await loadWorktreeRow(deps, orgId, sourceId, options);
  const repoPath = await resolveReadySourcePath({
    materializations: deps.materializations,
    orgId,
    sourceId,
    hostId: options.hostId,
  });
  const observed =
    deps.isLocalHost && row.state === 'ready'
      ? await deps.driver.observeWorktree(row.path).catch(() => null)
      : null;
  return {
    kind: row.isPrimary ? 'inplace' : 'standalone',
    cwd: row.path,
    repoPath,
    record,
    worktree: observed?.branch ? { ...row, branch: observed.branch } : row,
  };
}

async function loadWorktreeRow(
  deps: ResolveGitWorktreeDeps,
  orgId: string,
  sourceId: string,
  options: ResolveGitWorktreeOptions,
): Promise<RepositoryWorktree> {
  const requestedId = options.worktreeId?.trim();
  const row = requestedId
    ? await deps.worktrees.findById(orgId, requestedId)
    : await deps.worktrees.findPrimary(orgId, sourceId, options.hostId);
  if (!row) {
    if (requestedId) {
      throw new WorktreeNotFoundException(requestedId);
    }
    throw new SourcePrimaryWorktreeMissingException(sourceId, options.hostId);
  }
  if (row.sourceId !== sourceId) {
    throw new WorktreeNotFoundException(row.id);
  }
  if (row.hostId !== options.hostId) {
    throw new SourceHostMismatchException(sourceId, row.hostId, options.hostId);
  }
  if (row.layoutVersion !== 2) {
    throw new LegacyLayoutUnsupportedException(row.id);
  }
  if (row.state !== 'ready') {
    throw new WorktreeSourceNotReadyException(sourceId, row.hostId);
  }
  return row;
}

export interface ReadySourcePathInput {
  materializations: SourceMaterializationPort;
  orgId: string;
  sourceId: string;
  hostId: string;
}

export async function resolveReadySourcePath(input: ReadySourcePathInput): Promise<string> {
  const materialization = await input.materializations.find(
    input.orgId,
    input.sourceId,
    input.hostId,
  );
  if (
    materialization?.state === 'ready' &&
    materialization.layoutVersion === 2 &&
    materialization.localPath
  ) {
    return materialization.localPath;
  }
  if (materialization?.layoutVersion === 1) {
    throw new LegacyLayoutUnsupportedException(input.sourceId);
  }
  const projection = await input.materializations.findProjection(
    input.orgId,
    input.sourceId,
    input.hostId,
  );
  if (projection?.state === 'ready' && projection.layoutVersion === 2 && projection.localPath) {
    return projection.localPath;
  }
  if (projection?.layoutVersion === 1) {
    throw new LegacyLayoutUnsupportedException(input.sourceId);
  }
  throw new SourceMaterializationAbsentException(input.sourceId, input.hostId);
}
