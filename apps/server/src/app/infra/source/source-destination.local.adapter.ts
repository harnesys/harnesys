import type { Stats } from 'node:fs';
import { lstat, mkdir, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, posix, win32 } from 'node:path';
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
import { MAX_PATH_LENGTH, safeFolderName, sourcePathKey } from '../../domain/source/source-path.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';

const DIRECTORY_MODE = 0o700;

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

function isEqualOrAncestor(candidateKey: string, rootKey: string): boolean {
  if (candidateKey === rootKey) {
    return true;
  }
  const prefix = candidateKey.endsWith('/') ? candidateKey : `${candidateKey}/`;
  return rootKey.startsWith(prefix);
}

function protectedRoots(layout: HostFsLayoutPort, orgId: string): string[] {
  return [
    homedir(),
    layout.home(),
    layout.orgDir(orgId),
    layout.orgDataDir(orgId),
    layout.orgSourcesDir(orgId),
    layout.orgWorkspaceSourcePath(orgId),
    layout.pluginsDataDir(orgId),
    layout.runDir(),
  ];
}

function assertNotProtected(
  path: string,
  layout: HostFsLayoutPort,
  orgId: string,
  allowWorkspaceTarget: boolean,
): void {
  const candidateKey = sourcePathKey(path);
  const workspaceKey = sourcePathKey(layout.orgWorkspaceSourcePath(orgId));
  for (const root of protectedRoots(layout, orgId)) {
    const rootKey = sourcePathKey(root);
    if (allowWorkspaceTarget && rootKey === workspaceKey) {
      continue;
    }
    if (isEqualOrAncestor(candidateKey, rootKey)) {
      throw new SourcePathProtectedException(path);
    }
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
    const parent = dirname(input.path);
    const parentInfo = await stat(parent).catch(() => null);
    if (!parentInfo?.isDirectory()) {
      throw new SourcePathInvalidException(`parent directory does not exist: ${parent}`);
    }
    const targetInfo = await lstat(input.path).catch(() => null);
    if (targetInfo?.isSymbolicLink()) {
      throw new SourcePathInvalidException(`source path is a symbolic link: ${input.path}`);
    }
    if (targetInfo) {
      if (!targetInfo.isDirectory()) {
        throw new SourcePathTakenException(input.path);
      }
      if (!input.mustExist && (await readdir(input.path)).length > 0) {
        throw new SourcePathTakenException(input.path);
      }
    } else if (input.mustExist) {
      throw new SourcePathInvalidException(`directory does not exist: ${input.path}`);
    }
    const canonicalParent = await realpath(parent);
    const canonicalPath = join(canonicalParent, basename(input.path));
    if (canonicalPath.length > MAX_PATH_LENGTH) {
      throw new PathTooLongException(canonicalPath, MAX_PATH_LENGTH);
    }
    assertNotProtected(
      canonicalPath,
      this.layout,
      input.orgId,
      input.allowWorkspaceTarget === true,
    );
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
