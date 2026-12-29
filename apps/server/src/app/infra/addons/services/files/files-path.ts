import { lstat, readlink, realpath, stat as statFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { AddonError } from '@harnesys/sdk';

const MAX_SYMLINK_HOPS = 40;
const WALKABLE_FS_ERRORS = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM']);

type TargetAncestorStep = { done: true; path: string } | { done: false; nextPath: string };

export async function canonicalizeTargetPath(targetPath: string): Promise<string> {
  let current = resolve(targetPath);
  for (let hop = 0; hop <= MAX_SYMLINK_HOPS; hop += 1) {
    const direct = await tryRealpathTarget(current, targetPath);
    if (direct !== null) {
      return direct;
    }
    const step = await stepTargetAncestor(current, targetPath);
    if (step.done) {
      return step.path;
    }
    current = step.nextPath;
  }
  throw new AddonError('invalid_params', {
    detail: `symbolic link loop in path: ${targetPath}`,
  });
}

export function isWithinRoot(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return candidate.startsWith(prefix);
}

export async function fileInfo(
  absolute: string,
  rawPath: string,
): Promise<{ size: number; mtime: Date }> {
  const info = await statFile(absolute).catch(() => null);
  if (info === null || !info.isFile()) {
    throw new AddonError('not_found', { detail: `no such file: ${rawPath}` });
  }
  return { size: info.size, mtime: info.mtime };
}

export function mediaTypeOf(absolute: string): string {
  return Bun.file(absolute).type || 'application/octet-stream';
}

async function tryRealpathTarget(current: string, targetPath: string): Promise<string | null> {
  try {
    return await realpath(current);
  } catch (err) {
    const code = fsErrorCode(err);
    if (code === 'ELOOP') {
      throw new AddonError('invalid_params', {
        detail: `symbolic link loop in path: ${targetPath}`,
      });
    }
    if (code !== undefined && WALKABLE_FS_ERRORS.has(code)) {
      return null;
    }
    throw new AddonError('invalid_params', {
      detail: `unable to resolve path: ${targetPath}`,
    });
  }
}

async function expandTargetLinkStep(
  cursor: string,
  suffix: readonly string[],
  targetPath: string,
): Promise<TargetAncestorStep> {
  const linkTarget = await readlink(cursor).catch(() => null);
  if (linkTarget === null) {
    throw new AddonError('invalid_params', {
      detail: `unable to read symbolic link in path: ${targetPath}`,
    });
  }
  const parentReal = await realpath(dirname(cursor)).catch(() => dirname(cursor));
  const resolvedTarget = resolve(parentReal, linkTarget);
  const nextPath = suffix.length === 0 ? resolvedTarget : join(resolvedTarget, ...suffix);
  return { done: false, nextPath };
}

async function stepTargetAncestor(
  current: string,
  targetPath: string,
): Promise<TargetAncestorStep> {
  const suffix: string[] = [];
  let cursor = current;
  while (true) {
    const info = await lstat(cursor).catch(() => null);
    if (info !== null) {
      if (info.isSymbolicLink()) {
        return await expandTargetLinkStep(cursor, suffix, targetPath);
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

function fsErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}
