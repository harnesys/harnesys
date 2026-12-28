import { lstatSync, readlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { HttpException } from '@harnesys/brix';
import type { HostDirectoryListing } from '../../domain/content/host-directory.ts';
import type {
  WorkerHostBrowseRequest,
  WorkerHostOp,
} from '../../domain/content/worker-content.protocol.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { SourcePathProtectedException } from '../../domain/source/source.error.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { canonicalizePathSync } from './worker-content-containment.ts';

const SENSITIVE_SYSTEM_ROOTS = [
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

interface HostOpProtectedRules {
  userHomeKeys: readonly string[];
  strictSubtreeKeys: readonly string[];
  homeKeys: readonly string[];
  ownOrgSourcesKeys: readonly string[];
}

function expandHomePath(path: string): string {
  if (path === '~') {
    return homedir();
  }
  if (path.startsWith('~/')) {
    return join(homedir(), path.slice(2));
  }
  return path;
}

function expandPathKeysSync(paths: readonly string[]): string[] {
  const keys = new Set<string>();
  for (const entry of paths) {
    const resolved = resolve(entry);
    keys.add(sourcePathKey(resolved));
    keys.add(sourcePathKey(canonicalizePathSync(resolved, false)));
  }
  return [...keys];
}

function resolveCandidatePathsSync(resolvedPath: string): string[] {
  const paths = new Set<string>([resolvedPath]);
  paths.add(canonicalizePathSync(resolvedPath, true));
  try {
    const info = lstatSync(resolvedPath);
    if (info.isSymbolicLink()) {
      const linkTarget = readlinkSync(resolvedPath);
      const resolvedTarget = resolve(dirname(resolvedPath), linkTarget);
      paths.add(resolvedTarget);
      paths.add(canonicalizePathSync(resolvedTarget, true));
    }
  } catch {
    // target may not exist yet (e.g. mkdir-dir)
  }
  return [...paths];
}

function isSameOrDescendant(candidateKey: string, rootKey: string): boolean {
  if (candidateKey === rootKey) {
    return true;
  }
  const prefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`;
  return candidateKey.startsWith(prefix);
}

function isStrictDescendant(candidateKey: string, rootKey: string): boolean {
  const prefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`;
  return candidateKey !== rootKey && candidateKey.startsWith(prefix);
}

function buildHostOpProtectedRules(layout: HostFsLayoutPort, orgId: string): HostOpProtectedRules {
  const userHome = homedir();
  const sensitiveHomePaths = SENSITIVE_HOME_ENTRIES.map((entry) => join(userHome, entry));
  return {
    userHomeKeys: expandPathKeysSync([userHome]),
    strictSubtreeKeys: expandPathKeysSync([
      layout.runDir(),
      layout.orgDir(orgId),
      layout.pluginsDataDir(orgId),
      layout.nodesDir(),
      layout.marketplacesDir(),
      ...sensitiveHomePaths,
      ...SENSITIVE_SYSTEM_ROOTS,
    ]),
    homeKeys: expandPathKeysSync([layout.home()]),
    ownOrgSourcesKeys: expandPathKeysSync([layout.orgSourcesDir(orgId)]),
  };
}

function isProtectedCandidate(
  candidatePath: string,
  rules: HostOpProtectedRules,
  op: WorkerHostOp,
): boolean {
  const candidateKey = sourcePathKey(resolve(candidatePath));
  if (op === 'mkdir-dir' && (candidateKey === '/' || rules.userHomeKeys.includes(candidateKey))) {
    return true;
  }
  if (rules.strictSubtreeKeys.some((rootKey) => isSameOrDescendant(candidateKey, rootKey))) {
    return true;
  }
  if (rules.homeKeys.some((homeKey) => isSameOrDescendant(candidateKey, homeKey))) {
    if (op === 'mkdir-dir') {
      return !rules.ownOrgSourcesKeys.some((srcKey) => isStrictDescendant(candidateKey, srcKey));
    }
    return !rules.ownOrgSourcesKeys.some((srcKey) => isSameOrDescendant(candidateKey, srcKey));
  }
  return false;
}

function isAnyCandidateProtected(
  resolvedPath: string,
  rules: HostOpProtectedRules,
  op: WorkerHostOp,
): boolean {
  return resolveCandidatePathsSync(resolvedPath).some((candidate) =>
    isProtectedCandidate(candidate, rules, op),
  );
}

export function resolveAllowedHostOpPath(
  orgId: string,
  req: WorkerHostBrowseRequest,
  layout: HostFsLayoutPort,
): string {
  const rawPath = req.absolutePath.trim();
  if (rawPath.length === 0 || rawPath.includes('\0')) {
    throw new HttpException(400, 'SOURCE_PATH_INVALID', 'absolutePath is required');
  }
  if (rawPath !== '~' && !rawPath.startsWith('~/') && !rawPath.startsWith('/')) {
    throw new HttpException(400, 'SOURCE_PATH_INVALID', 'absolutePath must be absolute');
  }
  const resolved = resolve(expandHomePath(rawPath));
  const rules = buildHostOpProtectedRules(layout, orgId);
  if (isAnyCandidateProtected(resolved, rules, req.op)) {
    throw new SourcePathProtectedException(req.absolutePath);
  }
  return resolved;
}

export function filterHostDirectoryListing(
  orgId: string,
  listing: HostDirectoryListing,
  layout: HostFsLayoutPort,
): HostDirectoryListing {
  const rules = buildHostOpProtectedRules(layout, orgId);
  const isBlocked = (target: string): boolean => {
    try {
      return isAnyCandidateProtected(resolve(target), rules, 'list-dirs');
    } catch {
      return true;
    }
  };
  return {
    path: listing.path,
    parent: listing.parent !== null && !isBlocked(listing.parent) ? listing.parent : null,
    entries: listing.entries.filter((entry) => !isBlocked(entry.path)),
  };
}
