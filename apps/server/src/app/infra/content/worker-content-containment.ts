import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { HttpException } from '@harnesys/brix';
import type { WorkerContentRequest } from '../../domain/content/worker-content.protocol.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  SourcePathInvalidException,
  SourcePathNotFoundException,
  SourcePathNotLocalException,
} from '../../domain/source/source.error.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';

const WALKABLE_FS_ERRORS = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM']);

export interface WorkerContainmentDeps {
  materializations: SourceMaterializationPort;
  worktrees: RepositoryWorktreePort;
  driver: SourceDriverPort;
  machineConfig: MachineConfigPort;
}

function fsErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function tryRealpathSync(targetPath: string, mapLoopToInvalid: boolean): string | null {
  try {
    return realpathSync(targetPath);
  } catch (err) {
    const code = fsErrorCode(err);
    if (code === 'ELOOP' && mapLoopToInvalid) {
      throw new SourcePathInvalidException(
        `source path contains a symbolic link loop: ${targetPath}`,
      );
    }
    if (code !== undefined && WALKABLE_FS_ERRORS.has(code)) {
      return null;
    }
    if (!mapLoopToInvalid) {
      return null;
    }
    throw err;
  }
}

export function canonicalizePathSync(targetPath: string, mapLoopToInvalid: boolean): string {
  const resolved = resolve(targetPath);
  const direct = tryRealpathSync(resolved, mapLoopToInvalid);
  if (direct !== null) {
    return direct;
  }
  const missingSegments: string[] = [];
  let cursor = resolved;
  while (true) {
    const parent = dirname(cursor);
    if (parent === cursor) {
      return resolved;
    }
    missingSegments.unshift(basename(cursor));
    cursor = parent;
    const realAncestor = tryRealpathSync(cursor, mapLoopToInvalid);
    if (realAncestor !== null) {
      return join(realAncestor, ...missingSegments);
    }
  }
}

function canonicalExistingDir(rawPath: string): string | null {
  if (!rawPath.startsWith('/') || rawPath.includes('\0')) {
    return null;
  }
  try {
    const canonical = realpathSync(resolve(rawPath));
    return statSync(canonical).isDirectory() ? canonical : null;
  } catch {
    return null;
  }
}

function assertValidContentPathShape(path: string): void {
  if (!path.startsWith('/') || path.includes('\0')) {
    throw new HttpException(403, 'FORBIDDEN', 'path is not registered for this organization');
  }
}

export async function resolveRegisteredContentRoot(
  orgId: string,
  req: WorkerContentRequest,
  deps: WorkerContainmentDeps,
): Promise<string> {
  const hostId = deps.machineConfig.get().id;
  const mat = await deps.materializations.find(orgId, req.sourceId, hostId);
  if (mat === null || mat.state !== 'ready' || !mat.localPath) {
    throw new HttpException(
      403,
      'FORBIDDEN',
      'source path is not registered for this organization',
    );
  }
  const registeredSourceRoot = canonicalExistingDir(mat.localPath);
  if (registeredSourceRoot === null) {
    throw new SourcePathNotFoundException(mat.localPath);
  }
  assertMatchingSourcePath(req.sourcePath, registeredSourceRoot);
  if (req.worktreeId === undefined) {
    if (req.sourcePath === undefined) {
      throw new SourcePathNotLocalException(req.sourceId);
    }
    return registeredSourceRoot;
  }
  return await resolveRegisteredWorktreeRoot({
    orgId,
    hostId,
    req,
    registeredSourceRoot,
    deps,
  });
}

function assertMatchingSourcePath(
  sourcePath: string | undefined,
  registeredSourceRoot: string,
): void {
  if (sourcePath === undefined) {
    return;
  }
  assertValidContentPathShape(sourcePath);
  const requestedSource = canonicalExistingDir(sourcePath);
  if (
    requestedSource === null ||
    sourcePathKey(requestedSource) !== sourcePathKey(registeredSourceRoot)
  ) {
    throw new HttpException(
      403,
      'FORBIDDEN',
      'sourcePath does not match registered org materialization',
    );
  }
}

interface ResolveWorktreeInput {
  orgId: string;
  hostId: string;
  req: WorkerContentRequest;
  registeredSourceRoot: string;
  deps: WorkerContainmentDeps;
}

function verifyStoredWorktree(
  wt: RepositoryWorktree,
  input: ResolveWorktreeInput,
  requestedKey: string,
): string {
  const { req, hostId } = input;
  if (wt.sourceId !== req.sourceId || wt.hostId !== hostId || wt.state !== 'ready' || !wt.path) {
    throw new HttpException(403, 'FORBIDDEN', 'worktree is not registered for this organization');
  }
  const registeredWtKey = sourcePathKey(canonicalizePathSync(wt.path, false));
  if (requestedKey !== registeredWtKey) {
    throw new HttpException(
      403,
      'FORBIDDEN',
      'worktreePath does not match registered org worktree',
    );
  }
  const existingDir = canonicalExistingDir(wt.path);
  if (existingDir === null) {
    throw new SourcePathNotFoundException(req.worktreePath ?? wt.path);
  }
  return existingDir;
}

async function resolveRegisteredWorktreeRoot(input: ResolveWorktreeInput): Promise<string> {
  const { orgId, req, registeredSourceRoot, deps } = input;
  if (req.worktreePath === undefined) {
    throw new SourcePathNotLocalException(req.worktreeId ?? req.sourceId);
  }
  assertValidContentPathShape(req.worktreePath);
  const requestedKey = sourcePathKey(canonicalizePathSync(req.worktreePath, true));
  const wt = await deps.worktrees.findById(orgId, req.worktreeId ?? '');
  if (wt !== null) {
    return verifyStoredWorktree(wt, input, requestedKey);
  }
  const checkedOut = await deps.driver.listCheckedOutBranches(registeredSourceRoot).catch(() => []);
  for (const entry of checkedOut) {
    const entryDir = canonicalExistingDir(entry.path);
    if (entryDir !== null && sourcePathKey(entryDir) === requestedKey) {
      return entryDir;
    }
  }
  throw new HttpException(403, 'FORBIDDEN', 'worktreePath is not registered for this organization');
}
