import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

function realpathOrResolve(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}
function canonicalPath(target: string): string {
  let current = path.resolve(target);
  const suffix: string[] = [];
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(target);
    }
    suffix.unshift(path.basename(current));
    current = parent;
  }
  return path.resolve(realpathOrResolve(current), ...suffix);
}
export function isWithin(workdir: string, resolved: string): boolean {
  if (resolved === workdir) {
    return true;
  }
  const prefix = workdir.endsWith(path.sep) ? workdir : `${workdir}${path.sep}`;
  return resolved.startsWith(prefix);
}

function absoluteOf(cwd: string, target: string): string {
  const workdir = realpathOrResolve(path.resolve(cwd));
  return path.isAbsolute(target) ? path.resolve(target) : path.resolve(workdir, target);
}

export function resolveWorkdirPath(cwd: string, target: string, root?: string): string {
  const workdir = realpathOrResolve(path.resolve(cwd));
  const jail = root ? realpathOrResolve(path.resolve(root)) : workdir;
  const canonical = canonicalPath(absoluteOf(cwd, target));
  if (!isWithin(jail, canonical) || !isWithin(workdir, canonical)) {
    throw new Error(`Path escapes workdir: ${target}`);
  }
  return canonical;
}

export function resolveAllowedPath(
  cwd: string,
  target: string,
  allowedRoots: string[],
  root?: string,
): string {
  return checkAllowedCanonical(
    cwd,
    canonicalPath(absoluteOf(cwd, target)),
    target,
    allowedRoots,
    root,
  );
}

export function resolveAllowedPathNoFollow(
  cwd: string,
  target: string,
  allowedRoots: string[],
  root?: string,
): string {
  return checkAllowedCanonical(
    cwd,
    canonicalizePathNoFollow(cwd, target),
    target,
    allowedRoots,
    root,
  );
}

function checkAllowedCanonical(
  cwd: string,
  canonical: string,
  target: string,
  allowedRoots: string[],
  root?: string,
): string {
  const workdir = realpathOrResolve(path.resolve(cwd));
  if (isWithin(workdir, canonical)) {
    const jail = root ? realpathOrResolve(path.resolve(root)) : workdir;
    if (!isWithin(jail, canonical)) {
      throw new Error(`Path escapes workdir: ${target}`);
    }
    return canonical;
  }
  for (const candidate of allowedRoots) {
    if (isWithin(realpathOrResolve(path.resolve(candidate)), canonical)) {
      return canonical;
    }
  }
  throw new Error(
    `Path escapes workdir: ${target} — use a path relative to the run workdir or a path inside one of the allowed roots`,
  );
}

export function canonicalizePath(cwd: string, target: string): string {
  return canonicalPath(absoluteOf(cwd, target));
}

export function canonicalizePathNoFollow(cwd: string, target: string): string {
  const absolute = absoluteOf(cwd, target);
  return path.resolve(canonicalPath(path.dirname(absolute)), path.basename(absolute));
}

export function displayPath(absolute: string, runRoot: string | undefined): string {
  const canonical = path.resolve(absolute);
  if (runRoot === undefined) {
    return canonical;
  }
  const root = path.resolve(runRoot);
  if (canonical === root || !canonical.startsWith(`${root}${path.sep}`)) {
    return canonical;
  }
  return path.relative(root, canonical).split(path.sep).join('/');
}
