import { stat } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { OrgBackupSourceEntry } from '../../domain/machine/org-data-pack.port.ts';
import { OrgBackupInvalidException } from '../../domain/org/org.error.ts';
import { EXTERNAL_DIR } from './org-data-pack.types.ts';

export async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export function isInside(root: string, candidate: string): boolean {
  const resolvedRoot = resolve(root);
  const resolvedCandidate = resolve(candidate);
  return (
    resolvedCandidate === resolvedRoot || resolvedCandidate.startsWith(`${resolvedRoot}${sep}`)
  );
}

export function isPrimary(value: number | boolean): boolean {
  return value === 1 || value === true;
}

export function sourceStagePath(
  staging: string,
  dataDir: string,
  hostId: string,
  entry: OrgBackupSourceEntry,
  worktree: { id: string; path: string } | null,
): string {
  const recorded = worktree?.path ?? entry.path;
  if (isInside(dataDir, recorded)) {
    return join(staging, 'data', relative(dataDir, recorded));
  }
  if (worktree === null) {
    return join(staging, EXTERNAL_DIR, entry.sourceId, hostId, 'root');
  }
  return join(staging, EXTERNAL_DIR, entry.sourceId, hostId, 'worktrees', worktree.id);
}

export function planPath(input: {
  recorded: string;
  originDataDir: string;
  targetDataDir: string;
  remap: ReadonlyMap<string, string>;
  sourceRoot: string;
  worktreePath: string | null;
}): string {
  const { recorded, originDataDir, targetDataDir, remap, sourceRoot, worktreePath } = input;
  if (isInside(originDataDir, recorded)) {
    return join(targetDataDir, relative(originDataDir, recorded));
  }
  const direct = remap.get(resolve(recorded));
  if (direct !== undefined) {
    return direct;
  }
  if (worktreePath !== null) {
    const rootRemap = remap.get(resolve(sourceRoot));
    if (rootRemap !== undefined) {
      return join(rootRemap, basename(worktreePath));
    }
  }
  return resolve(recorded);
}

export function normalizeRemap(
  externalRemap: ReadonlyMap<string, string> | undefined,
): Map<string, string> {
  const remap = new Map<string, string>();
  if (externalRemap === undefined) {
    return remap;
  }
  for (const [from, to] of externalRemap) {
    if (!isAbsolute(from) || !isAbsolute(to) || from.includes('\0') || to.includes('\0')) {
      throw new OrgBackupInvalidException('external path remap must be absolute');
    }
    const resolvedFrom = resolve(from);
    const resolvedTo = resolve(to);
    if (from.split(sep).includes('..') || to.split(sep).includes('..')) {
      throw new OrgBackupInvalidException('external path remap must not contain ".."');
    }
    remap.set(resolvedFrom, resolvedTo);
  }
  return remap;
}

export function rewriteManaged(
  recorded: string | null,
  originDataDir: string,
  targetDataDir: string,
): string {
  if (recorded === null) {
    return targetDataDir;
  }
  return isInside(originDataDir, recorded)
    ? join(targetDataDir, relative(originDataDir, recorded))
    : resolve(recorded);
}
