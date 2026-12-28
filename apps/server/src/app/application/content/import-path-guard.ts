import { lstat, readlink, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { ValidationException } from '@harnesys/brix';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { SourcePathProtectedException } from '../../domain/source/source.error.ts';
import { isSameOrNestedPath, sourcePathKey } from '../../domain/source/source-path.ts';
import type { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { workspaceProtectedRoots } from '../threads/resolve-run-environment.ts';

const MAX_SYMLINK_HOPS = 40;
const WALKABLE_FS_ERRORS = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM']);

const SYSTEM_ROOTS = [
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/lib64',
  '/proc',
  '/root',
  '/sbin',
  '/sys',
  '/usr',
  '/var',
  '/System',
  '/Library',
] as const;

const SENSITIVE_HOME_ENTRIES = [
  '.ssh',
  '.gnupg',
  '.aws',
  '.kube',
  '.docker',
  '.npmrc',
  '.netrc',
  '.git-credentials',
] as const;

type AncestorStep = { done: true; path: string } | { done: false; nextPath: string };

function fsErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export function isPathWithinRoot(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return candidate.startsWith(prefix);
}

async function tryDirectRealpath(
  current: string,
  targetPath: string,
  strictLoops: boolean,
): Promise<string | null> {
  try {
    return await realpath(current);
  } catch (err) {
    const code = fsErrorCode(err);
    if (code === 'ELOOP' && strictLoops) {
      throw new ValidationException(`import path contains a symbolic link loop: ${targetPath}`);
    }
    if (code !== undefined && WALKABLE_FS_ERRORS.has(code)) {
      return null;
    }
    if (strictLoops) {
      throw new ValidationException(`unable to resolve import path: ${targetPath}`);
    }
    return current;
  }
}

async function expandLinkStep(
  cursor: string,
  suffix: readonly string[],
  current: string,
  targetPath: string,
  strictLoops: boolean,
): Promise<AncestorStep> {
  const linkTarget = await readlink(cursor).catch(() => null);
  if (linkTarget === null) {
    if (strictLoops) {
      throw new ValidationException(`unable to read symlink in import path: ${targetPath}`);
    }
    return { done: true, path: current };
  }
  const parentDir = await realpath(dirname(cursor)).catch(() => dirname(cursor));
  const resolvedTarget = resolve(parentDir, linkTarget);
  const nextPath = suffix.length === 0 ? resolvedTarget : join(resolvedTarget, ...suffix);
  return { done: false, nextPath };
}

async function stepDeepestHostAncestor(
  current: string,
  targetPath: string,
  strictLoops: boolean,
): Promise<AncestorStep> {
  const suffix: string[] = [];
  let cursor = current;
  while (true) {
    const info = await lstat(cursor).catch(() => null);
    if (info !== null) {
      if (info.isSymbolicLink()) {
        return await expandLinkStep(cursor, suffix, current, targetPath, strictLoops);
      }
      const realCursor = await realpath(cursor).catch(() => cursor);
      return { done: true, path: suffix.length === 0 ? realCursor : join(realCursor, ...suffix) };
    }
    const parent = dirname(cursor);
    if (parent === cursor) {
      return { done: true, path: current };
    }
    suffix.unshift(basename(cursor));
    cursor = parent;
  }
}

export async function canonicalizeHostPath(
  targetPath: string,
  strictLoops = true,
): Promise<string> {
  let current = resolve(targetPath);
  for (let hop = 0; hop <= MAX_SYMLINK_HOPS; hop += 1) {
    const direct = await tryDirectRealpath(current, targetPath, strictLoops);
    if (direct !== null) {
      return direct;
    }
    const step = await stepDeepestHostAncestor(current, targetPath, strictLoops);
    if (step.done) {
      return step.path;
    }
    current = step.nextPath;
  }
  if (strictLoops) {
    throw new ValidationException(`import path contains a symbolic link loop: ${targetPath}`);
  }
  return current;
}

function isEqualOrAncestor(candidateKey: string, rootKey: string): boolean {
  if (candidateKey === rootKey) {
    return true;
  }
  const prefix = candidateKey.endsWith('/') ? candidateKey : `${candidateKey}/`;
  return rootKey.startsWith(prefix);
}

async function expandPathKeys(paths: readonly string[]): Promise<string[]> {
  const keys = new Set<string>();
  for (const entry of paths) {
    const resolved = resolve(entry);
    keys.add(sourcePathKey(resolved));
    const canonical = await canonicalizeHostPath(resolved, false);
    keys.add(sourcePathKey(canonical));
  }
  return [...keys];
}

export async function assertImportPathNotProtected(
  candidatePath: string,
  reportedPath: string,
  layout: HostFsLayoutPort,
  orgId: string,
): Promise<void> {
  const candidateKey = sourcePathKey(resolve(candidatePath));
  if (candidateKey === '/') {
    throw new SourcePathProtectedException(reportedPath);
  }
  const userHome = homedir();
  const sensitiveHomePaths = SENSITIVE_HOME_ENTRIES.map((entry) => join(userHome, entry));
  const [ancestorOnlyKeys, protectedSubtreeKeys] = await Promise.all([
    expandPathKeys([userHome]),
    expandPathKeys([
      layout.home(),
      layout.runDir(),
      layout.nodesDir(),
      layout.marketplacesDir(),
      ...workspaceProtectedRoots(layout, orgId),
      ...sensitiveHomePaths,
      ...SYSTEM_ROOTS.filter((root) => root !== '/'),
    ]),
  ]);

  if (ancestorOnlyKeys.some((rootKey) => isEqualOrAncestor(candidateKey, rootKey))) {
    throw new SourcePathProtectedException(reportedPath);
  }
  if (
    protectedSubtreeKeys.some(
      (rootKey) => rootKey !== '/' && isSameOrNestedPath(candidateKey, rootKey),
    )
  ) {
    throw new SourcePathProtectedException(reportedPath);
  }
}

export async function resolveOrgImportRoots(
  orgId: string,
  hostId: string,
  sourcePaths: SourcePathRegistryPort,
  layout: HostFsLayoutPort,
): Promise<string[]> {
  const entries = await sourcePaths.listPaths(orgId, hostId);
  const candidates = new Set<string>();
  for (const entry of entries) {
    if (entry.state === 'ready' && entry.path.trim().length > 0 && isAbsolute(entry.path)) {
      candidates.add(entry.path);
    }
  }
  const workspacePath = layout.orgWorkspaceSourcePath(orgId);
  if (isAbsolute(workspacePath)) {
    candidates.add(workspacePath);
  }
  const roots = new Set<string>();
  for (const candidate of candidates) {
    try {
      roots.add(await realpath(candidate));
    } catch {
      // Skip roots that are not currently materialized on disk.
    }
  }
  return [...roots];
}
