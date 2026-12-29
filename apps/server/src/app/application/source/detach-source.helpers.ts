import { homedir } from 'node:os';
import { resolve } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import { SourcePathProtectedException } from '../../domain/source/source.error.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
} from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';

export interface HostPaths {
  hostId: string;
  paths: string[];
  sourcePath: string | null;
  partialPaths: string[];
}

export function collectHostPaths(
  locals: MaterializationRecord[],
  projections: MaterializationProjectionRecord[],
  worktreeRows: RepositoryWorktree[],
  distributionHostId: string | null,
): Map<string, HostPaths> {
  const result = new Map<string, HostPaths>();
  const ensure = (hostId: string): HostPaths => {
    const existing = result.get(hostId);
    if (existing) {
      return existing;
    }
    const created: HostPaths = { hostId, paths: [], sourcePath: null, partialPaths: [] };
    result.set(hostId, created);
    return created;
  };
  if (distributionHostId) {
    ensure(distributionHostId);
  }
  for (const local of locals) {
    applyLocal(ensure(local.hostId), local);
  }
  for (const projection of projections) {
    applyProjection(ensure(projection.hostId), projection);
  }
  for (const worktree of worktreeRows) {
    applyWorktree(ensure(worktree.hostId), worktree);
  }
  return result;
}

function applyLocal(entry: HostPaths, local: MaterializationRecord): void {
  if (local.layoutVersion < 2 || !local.localPath) {
    return;
  }
  entry.sourcePath = local.localPath;
  if (!entry.paths.includes(local.localPath)) {
    entry.paths.push(local.localPath);
  }
  if (local.operationId) {
    entry.partialPaths.push(`${local.localPath}.harnesys-partial-${local.operationId}`);
  }
}

function applyProjection(entry: HostPaths, projection: MaterializationProjectionRecord): void {
  if ((projection.layoutVersion ?? 1) < 2 || !projection.localPath) {
    return;
  }
  entry.sourcePath = entry.sourcePath ?? projection.localPath;
  if (!entry.paths.includes(projection.localPath)) {
    entry.paths.push(projection.localPath);
  }
}

function applyWorktree(entry: HostPaths, worktree: RepositoryWorktree): void {
  if (worktree.layoutVersion < 2 || worktree.isPrimary || !worktree.path) {
    return;
  }
  if (!entry.paths.includes(worktree.path)) {
    entry.paths.push(worktree.path);
  }
}

export function assertNotProtected(layout: HostFsLayoutPort, orgId: string, path: string): void {
  const candidate = sourcePathKey(resolve(path));
  const roots = [
    homedir(),
    process.env.HARNESYS_HOME,
    layout.orgDataDir(orgId),
    layout.orgDir(orgId),
    layout.runDir(),
    layout.pluginsDataDir(orgId),
    layout.orgSourcesDir(orgId),
  ].filter((root): root is string => typeof root === 'string' && root.length > 0);
  for (const root of roots) {
    const rootKey = sourcePathKey(resolve(root));
    const candidatePrefix = candidate.endsWith('/') ? candidate : `${candidate}/`;
    if (candidate === rootKey || rootKey.startsWith(candidatePrefix)) {
      throw new SourcePathProtectedException(path);
    }
  }
}

export function isUnder(candidate: string, root: string): boolean {
  const candidateKey = sourcePathKey(resolve(candidate));
  const rootKey = sourcePathKey(resolve(root));
  const rootPrefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`;
  return candidateKey === rootKey || candidateKey.startsWith(rootPrefix);
}
