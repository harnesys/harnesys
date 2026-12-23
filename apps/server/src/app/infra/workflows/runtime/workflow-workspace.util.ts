import { statSync } from 'node:fs';
import path from 'node:path';

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}

export function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

export function isPathInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export type CwdResolution =
  | { ok: true; path: string }
  | {
      ok: false;
      code: 'cwd_outside_workspace';
      message: string;
      workspaceRoot: string;
      cwd: string;
    };

export function resolveCwdWithinRoot(
  base: string,
  cwd: string | undefined,
  remote: boolean,
): CwdResolution {
  if (cwd === undefined || cwd.length === 0) {
    return { ok: true, path: base };
  }
  if (remote) {
    if (cwd.startsWith('/') || /^[A-Za-z]:[\\/]/.test(cwd)) {
      return {
        ok: false,
        code: 'cwd_outside_workspace',
        message: `cwd must be relative to the workspace root: ${cwd}`,
        workspaceRoot: base,
        cwd,
      };
    }
    const normalizedBase = path.posix.normalize(base);
    const resolved = path.posix.normalize(path.posix.join(normalizedBase, cwd));
    const rel = path.posix.relative(normalizedBase, resolved);
    if (rel === '..' || rel.startsWith('../') || path.posix.isAbsolute(rel)) {
      return {
        ok: false,
        code: 'cwd_outside_workspace',
        message: `cwd escapes the workspace root: ${cwd}`,
        workspaceRoot: base,
        cwd,
      };
    }
    return { ok: true, path: resolved };
  }
  const root = path.resolve(base);
  const resolved = path.isAbsolute(cwd) ? path.resolve(cwd) : path.resolve(root, cwd);
  if (!isPathInside(root, resolved)) {
    return {
      ok: false,
      code: 'cwd_outside_workspace',
      message: `cwd escapes the workspace root: ${cwd}`,
      workspaceRoot: root,
      cwd,
    };
  }
  return { ok: true, path: resolved };
}

/**
 * Kept for relative workspace subpaths that were already validated by
 * `assertRelativeSubpath`; script cwd resolution must use `resolveCwdWithinRoot`.
 */
export function composePath(base: string, subpath: string | undefined, remote: boolean): string {
  if (subpath === undefined || subpath.length === 0) {
    return base;
  }
  if (remote) {
    return path.posix.join(base, subpath);
  }
  return path.join(base, subpath);
}

export function plainRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
