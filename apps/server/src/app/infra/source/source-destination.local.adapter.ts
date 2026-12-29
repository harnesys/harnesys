// biome-ignore-all lint/style/noExcessiveLinesPerFile: path shape and protected-root validation share one adapter
import type { Stats } from 'node:fs';
import { lstat, mkdir, readdir, readlink, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, posix, resolve, win32 } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  SourcePathInvalidException,
  SourcePathOwnedByOtherOrgException,
  SourcePathProtectedException,
  SourcePathTakenException,
} from '../../domain/source/source.error.ts';
import {
  type DefaultSourcePathInput,
  type SourceDestinationEntryKind,
  type SourceDestinationPathInput,
  SourceDestinationPort,
  type SourceDestinationStat,
  type ValidateSourcePathInput,
} from '../../domain/source/source-destination.port.ts';
import { PathTooLongException } from '../../domain/source/source-path.error.ts';
import {
  isSameOrNestedPath,
  MAX_PATH_LENGTH,
  safeFolderName,
  sourcePathKey,
} from '../../domain/source/source-path.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';

const DIRECTORY_MODE = 0o700;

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

const WALKABLE_FS_ERRORS = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM']);

interface ProtectedPathRules {
  ancestorOnlyKeys: readonly string[];
  strictSubtreeKeys: readonly string[];
  homeScopedSubtreeKeys: readonly string[];
  orgSourcesKeys: readonly string[];
  workspaceKeys: readonly string[];
}

interface PathFlavor {
  readonly sep: string;
  basename(path: string): string;
  isAbsolute(path: string): boolean;
}

const PLATFORM_PATH: PathFlavor = process.platform === 'win32' ? win32 : posix;

export function assertSourcePathShape(path: string, pathFlavor: PathFlavor = PLATFORM_PATH): void {
  if (!pathFlavor.isAbsolute(path)) {
    throw new SourcePathInvalidException(`source path must be absolute: ${path}`);
  }
  if (path.includes('\0')) {
    throw new SourcePathInvalidException(`source path contains a NUL byte: ${path}`);
  }
  const segments = path.split(pathFlavor.sep === '\\' ? /[\\/]/ : /\//);
  if (segments.includes('..')) {
    throw new SourcePathInvalidException(`source path contains a parent segment: ${path}`);
  }
  if (pathFlavor.basename(path) === '') {
    throw new SourcePathInvalidException(`source path has an empty basename: ${path}`);
  }
}

function fsErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

async function tryRealpath(targetPath: string, mapLoopToInvalid: boolean): Promise<string | null> {
  try {
    return await realpath(targetPath);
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

async function canonicalizePath(
  targetPath: string,
  mapLoopToInvalid: boolean,
  depth = 0,
): Promise<string> {
  const resolved = resolve(targetPath);
  if (depth > 40) {
    if (mapLoopToInvalid) {
      throw new SourcePathInvalidException(
        `source path contains a symbolic link loop: ${targetPath}`,
      );
    }
    return resolved;
  }
  const direct = await tryRealpath(resolved, mapLoopToInvalid);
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
    const info = await lstat(cursor).catch(() => null);
    if (info?.isSymbolicLink()) {
      const linkTarget = await readlink(cursor).catch(() => null);
      if (linkTarget !== null) {
        const resolvedTarget = resolve(dirname(cursor), linkTarget);
        const canonicalTarget = await canonicalizePath(resolvedTarget, mapLoopToInvalid, depth + 1);
        return join(canonicalTarget, ...missingSegments);
      }
    }
    missingSegments.unshift(basename(cursor));
    cursor = parent;
    const realAncestor = await tryRealpath(cursor, mapLoopToInvalid);
    if (realAncestor !== null) {
      return join(realAncestor, ...missingSegments);
    }
  }
}

async function expandPathKeys(paths: readonly string[]): Promise<string[]> {
  const keys = new Set<string>();
  for (const entry of paths) {
    const resolved = resolve(entry);
    keys.add(sourcePathKey(resolved));
    const canonical = await canonicalizePath(resolved, false);
    keys.add(sourcePathKey(canonical));
  }
  return [...keys];
}

async function resolveCandidatePaths(resolvedPath: string): Promise<string[]> {
  const paths = new Set<string>([resolvedPath]);
  paths.add(await canonicalizePath(resolvedPath, true));
  const info = await lstat(resolvedPath).catch(() => null);
  if (info?.isSymbolicLink()) {
    const linkTarget = await readlink(resolvedPath).catch(() => null);
    if (linkTarget !== null) {
      const resolvedTarget = resolve(dirname(resolvedPath), linkTarget);
      paths.add(resolvedTarget);
      paths.add(await canonicalizePath(resolvedTarget, true));
    }
  }
  return [...paths];
}

function isEqualOrAncestor(candidateKey: string, rootKey: string): boolean {
  if (candidateKey === rootKey) {
    return true;
  }
  const prefix = candidateKey.endsWith('/') ? candidateKey : `${candidateKey}/`;
  return rootKey.startsWith(prefix);
}

function isStrictDescendant(childKey: string, parentKey: string): boolean {
  const prefix = parentKey.endsWith('/') ? parentKey : `${parentKey}/`;
  return childKey !== parentKey && childKey.startsWith(prefix);
}

async function buildProtectedPathRules(
  layout: HostFsLayoutPort,
  orgId: string,
): Promise<ProtectedPathRules> {
  const userHome = homedir();
  const sensitiveHomePaths = SENSITIVE_HOME_ENTRIES.map((entry) => join(userHome, entry));
  const [
    ancestorOnlyKeys,
    strictSubtreeKeys,
    homeScopedSubtreeKeys,
    orgSourcesKeys,
    workspaceKeys,
  ] = await Promise.all([
    expandPathKeys([userHome]),
    expandPathKeys([
      layout.runDir(),
      layout.orgDir(orgId),
      layout.pluginsDataDir(orgId),
      layout.nodesDir(),
      layout.marketplacesDir(),
      ...sensitiveHomePaths,
    ]),
    expandPathKeys([
      layout.home(),
      layout.orgDataDir(orgId),
      layout.orgSourcesDir(orgId),
      layout.orgWorkspaceSourcePath(orgId),
      ...SYSTEM_ROOTS.filter((root) => root !== '/'),
    ]),
    expandPathKeys([layout.orgSourcesDir(orgId)]),
    expandPathKeys([layout.orgWorkspaceSourcePath(orgId)]),
  ]);
  return {
    ancestorOnlyKeys,
    strictSubtreeKeys,
    homeScopedSubtreeKeys,
    orgSourcesKeys,
    workspaceKeys,
  };
}

function isAllowedManagedSourceTarget(
  candidateKey: string,
  rules: ProtectedPathRules,
  allowWorkspaceTarget: boolean,
): boolean {
  if (rules.workspaceKeys.some((wsKey) => candidateKey === wsKey)) {
    return allowWorkspaceTarget;
  }
  if (rules.workspaceKeys.some((wsKey) => isSameOrNestedPath(candidateKey, wsKey))) {
    return false;
  }
  return rules.orgSourcesKeys.some((srcKey) => isStrictDescendant(candidateKey, srcKey));
}

function assertNotProtected(
  candidatePath: string,
  reportedPath: string,
  rules: ProtectedPathRules,
  allowWorkspaceTarget: boolean,
): void {
  const candidateKey = sourcePathKey(resolve(candidatePath));
  if (candidateKey === '/') {
    throw new SourcePathProtectedException(reportedPath);
  }
  if (rules.ancestorOnlyKeys.some((rootKey) => isEqualOrAncestor(candidateKey, rootKey))) {
    throw new SourcePathProtectedException(reportedPath);
  }
  if (
    rules.strictSubtreeKeys.some(
      (rootKey) => rootKey !== '/' && isSameOrNestedPath(candidateKey, rootKey),
    )
  ) {
    throw new SourcePathProtectedException(reportedPath);
  }
  if (isAllowedManagedSourceTarget(candidateKey, rules, allowWorkspaceTarget)) {
    return;
  }
  if (
    rules.homeScopedSubtreeKeys.some(
      (rootKey) => rootKey !== '/' && isSameOrNestedPath(candidateKey, rootKey),
    )
  ) {
    throw new SourcePathProtectedException(reportedPath);
  }
}

function entryKind(info: Stats): SourceDestinationEntryKind {
  if (info.isSymbolicLink()) {
    return 'symlink';
  }
  if (info.isDirectory()) {
    return 'directory';
  }
  if (info.isFile()) {
    return 'file';
  }
  return 'other';
}

@Injectable()
export class SourceDestinationLocalAdapter extends SourceDestinationPort {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly registry: SourcePathRegistryPort,
    private readonly owners: SourcePathOwnerPort,
  ) {
    super();
  }

  async defaultPath(input: DefaultSourcePathInput): Promise<string> {
    return join(this.layout.orgSourcesDir(input.orgId), safeFolderName(input.folderName));
  }

  async validate(input: ValidateSourcePathInput): Promise<string> {
    assertSourcePathShape(input.path);
    const resolvedInput = resolve(input.path);
    const allowWorkspaceTarget = input.allowWorkspaceTarget === true;
    const rules = await buildProtectedPathRules(this.layout, input.orgId);
    const candidateVariants = await resolveCandidatePaths(resolvedInput);
    for (const candidate of candidateVariants) {
      assertNotProtected(candidate, input.path, rules, allowWorkspaceTarget);
    }
    const parent = dirname(resolvedInput);
    const parentInfo = await stat(parent).catch(() => null);
    if (!parentInfo?.isDirectory()) {
      throw new SourcePathInvalidException(`parent directory does not exist: ${parent}`);
    }
    const targetInfo = await lstat(resolvedInput).catch(() => null);
    if (targetInfo?.isSymbolicLink()) {
      throw new SourcePathInvalidException(`source path is a symbolic link: ${input.path}`);
    }
    if (targetInfo) {
      if (!targetInfo.isDirectory()) {
        throw new SourcePathTakenException(input.path);
      }
      if (!input.mustExist && (await readdir(resolvedInput)).length > 0) {
        throw new SourcePathTakenException(input.path);
      }
    } else if (input.mustExist) {
      throw new SourcePathInvalidException(`directory does not exist: ${input.path}`);
    }
    const canonicalParent = await realpath(parent);
    const canonicalPath = join(canonicalParent, basename(resolvedInput));
    if (canonicalPath.length > MAX_PATH_LENGTH) {
      throw new PathTooLongException(canonicalPath, MAX_PATH_LENGTH);
    }
    assertNotProtected(canonicalPath, input.path, rules, allowWorkspaceTarget);
    await this.registry.assertAvailable(input.orgId, input.hostId, canonicalPath);
    const owner = await this.owners.findOwner(sourcePathKey(canonicalPath), input.hostId);
    if (owner && owner.orgId !== input.orgId) {
      throw new SourcePathOwnedByOtherOrgException(canonicalPath, owner.orgId);
    }
    return canonicalPath;
  }

  async ensureParent(input: SourceDestinationPathInput): Promise<void> {
    await mkdir(dirname(input.path), { recursive: true, mode: DIRECTORY_MODE });
  }

  async stat(input: SourceDestinationPathInput): Promise<SourceDestinationStat> {
    try {
      const info = await lstat(input.path);
      const kind = entryKind(info);
      const empty = kind === 'directory' ? (await readdir(input.path)).length === 0 : false;
      return { exists: true, kind, empty };
    } catch {
      return { exists: false, kind: 'missing', empty: false };
    }
  }
}
