import { existsSync, lstatSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Source, SourceVcs } from '@harnesys/contracts';
import { decideSourceVcsUpdate } from '../../domain/source/decide-source-vcs.ts';
import type { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import {
  SourceDetachedHeadException,
  SourceNotFoundException,
  SourcePathInvalidException,
  SourcePathOwnedByOtherOrgException,
  SourcePathTakenException,
  SourceUnbornBranchException,
} from '../../domain/source/source.error.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import type { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { computeFolderFingerprint } from './folder-fingerprint.ts';
import type { SourceViewMapper } from './source-view.mapper.ts';

export interface LocalGitProbe {
  vcs: SourceVcs | null;
  branch: string | null;
  baseCommit: string | null;
}

export async function probeLocalGit(
  git: GitVcsPort,
  driver: SourceDriverPort,
  absolutePath: string,
): Promise<LocalGitProbe> {
  const dotGit = join(absolutePath, '.git');
  if (existsSync(dotGit) && lstatSync(dotGit).isFile()) {
    throw new SourcePathInvalidException(`linked worktrees are not supported: ${absolutePath}`);
  }
  if (
    !existsSync(dotGit) &&
    existsSync(join(absolutePath, 'HEAD')) &&
    statSync(join(absolutePath, 'objects'), { throwIfNoEntry: false })?.isDirectory()
  ) {
    throw new SourcePathInvalidException(`bare repositories are not supported: ${absolutePath}`);
  }
  const probe = await git.probe(absolutePath).catch(() => null);
  if (!probe?.isGit) {
    return { vcs: null, branch: null, baseCommit: null };
  }
  if (!probe.defaultBranch) {
    throw new SourceDetachedHeadException(absolutePath);
  }
  const observation = await driver.observeWorktree(absolutePath);
  const branch = observation.branch ?? probe.defaultBranch;
  if (!branch) {
    throw new SourceDetachedHeadException(absolutePath);
  }
  if (!observation.head) {
    throw new SourceUnbornBranchException(absolutePath);
  }
  const vcs = decideSourceVcsUpdate(null, probe) ?? {
    engine: 'git' as const,
    remoteUrl: probe.remoteUrl,
    credRef: null,
    defaultBranch: probe.defaultBranch,
    accountId: null,
    credentialKey: null,
  };
  return { vcs, branch, baseCommit: observation.head };
}

export async function folderFingerprintForAttach(
  isLocal: boolean,
  probe: LocalGitProbe | null,
  absolutePath: string,
): Promise<string | null> {
  if (!isLocal || probe?.vcs !== null) {
    return null;
  }
  return await computeFolderFingerprint(absolutePath);
}

export async function existingLocalResult(params: {
  sources: SourceRegistryPort;
  sourceView: SourceViewMapper;
  orgId: string;
  hostId: string;
  localHostId: string;
  existing: { sourceId: string; localPath: string | null };
}): Promise<Source> {
  const row = await params.sources.findById(params.orgId, params.existing.sourceId);
  if (!row) {
    throw new SourceNotFoundException(params.existing.sourceId);
  }
  return params.sourceView.toPublicSource(
    row,
    undefined,
    params.existing.localPath
      ? {
          path: params.existing.localPath,
          pathKind: params.hostId === params.localHostId ? 'local' : 'remote',
        }
      : null,
  );
}

export function resolveAttestedRemotePath(absolutePath: string): string {
  const trimmed = absolutePath.trim();
  if (!trimmed.startsWith('/')) {
    throw new SourcePathInvalidException(`path must be absolute: ${absolutePath}`);
  }
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : '/';
}

export async function assertLocalOwnerAvailable(params: {
  pathOwners: SourcePathOwnerPort;
  sources: SourceRegistryPort;
  orgId: string;
  hostId: string;
  path: string;
  pathKey: string;
}): Promise<void> {
  const owner = await params.pathOwners.findOwner(params.pathKey, params.hostId);
  if (!owner) {
    return;
  }
  if (owner.orgId !== params.orgId) {
    throw new SourcePathOwnedByOtherOrgException(params.path, owner.orgId);
  }
  if (await params.sources.findById(params.orgId, owner.sourceId)) {
    throw new SourcePathTakenException(params.path);
  }
}
