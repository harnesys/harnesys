import {
  existsSync,
  lstatSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  type Stats,
  statSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { PluginValidationException } from '../../domain/plugin/plugin.error.ts';

export const PLUGIN_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

const MAX_SYMLINK_HOPS = 40;

export function assertValidPluginName(rawName: string): string {
  if (
    rawName.length === 0 ||
    rawName !== rawName.trim() ||
    rawName.includes('/') ||
    rawName.includes('\\') ||
    rawName.includes('..') ||
    rawName.includes('\0') ||
    !PLUGIN_NAME_RE.test(rawName)
  ) {
    throw new PluginValidationException(`invalid plugin name: ${rawName}`);
  }
  return rawName;
}

export function isWithinRoot(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return candidate.startsWith(prefix);
}

export function isStrictlyWithinRoot(root: string, candidate: string): boolean {
  if (candidate === root) {
    return false;
  }
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return candidate.startsWith(prefix);
}

export function canonicalizePathSync(targetPath: string): string {
  let current = resolve(targetPath);
  for (let hop = 0; hop <= MAX_SYMLINK_HOPS; hop += 1) {
    try {
      return realpathSync(current);
    } catch (err) {
      const code = fsErrorCode(err);
      if (code === 'ELOOP') {
        throw new PluginValidationException(`symlink loop rejected: ${targetPath}`);
      }
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        throw new PluginValidationException(`unable to resolve path: ${targetPath}`);
      }
    }

    const step = stepExistingAncestorSync(current);
    if (step.done) {
      return step.path;
    }
    current = step.nextPath;
  }
  throw new PluginValidationException(`symlink loop rejected: ${targetPath}`);
}

type AncestorStep = { done: true; path: string } | { done: false; nextPath: string };

function lstatOrNull(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

function resolveSymlinkStep(cursor: string, suffix: readonly string[]): AncestorStep {
  const linkTarget = readlinkSync(cursor);
  let parentReal: string;
  try {
    parentReal = realpathSync(dirname(cursor));
  } catch {
    parentReal = dirname(cursor);
  }
  const resolvedTarget = resolve(parentReal, linkTarget);
  const nextPath = suffix.length === 0 ? resolvedTarget : join(resolvedTarget, ...suffix);
  return { done: false, nextPath };
}

function stepExistingAncestorSync(current: string): AncestorStep {
  const suffix: string[] = [];
  let cursor = current;
  while (true) {
    const info = lstatOrNull(cursor);
    if (info !== null) {
      if (info.isSymbolicLink()) {
        return resolveSymlinkStep(cursor, suffix);
      }
      const realCursor = realpathSync(cursor);
      return {
        done: true,
        path: suffix.length === 0 ? realCursor : join(realCursor, ...suffix),
      };
    }
    const parent = dirname(cursor);
    if (parent === cursor) {
      return { done: true, path: current };
    }
    suffix.unshift(basename(cursor));
    cursor = parent;
  }
}

export function assertPathStrictlyInsideRoot(
  candidate: string,
  root: string,
  label: string,
): string {
  if (candidate.includes('\0') || root.includes('\0')) {
    throw new PluginValidationException(`${label} contains null byte`);
  }
  const resolvedRoot = resolve(root);
  const resolvedCandidate = resolve(candidate);
  if (!isStrictlyWithinRoot(resolvedRoot, resolvedCandidate)) {
    throw new PluginValidationException(`${label} escapes root directory`);
  }
  const canonicalRoot = canonicalizePathSync(resolvedRoot);
  const canonicalCandidate = canonicalizePathSync(resolvedCandidate);
  if (!isStrictlyWithinRoot(canonicalRoot, canonicalCandidate)) {
    throw new PluginValidationException(`${label} escapes root directory`);
  }
  return canonicalCandidate;
}

export function assertNoEscapingSymlinks(rootDir: string): void {
  const canonicalRoot = realpathSync(resolve(rootDir));
  walkAndVerifySymlinks(canonicalRoot, canonicalRoot);
}

function walkAndVerifySymlinks(currentDir: string, canonicalRoot: string): void {
  const entries = readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = join(currentDir, entry.name);
    const stat = lstatSync(entryPath);
    if (stat.isSymbolicLink()) {
      const linkTarget = readlinkSync(entryPath);
      if (isAbsolute(linkTarget)) {
        throw new PluginValidationException(
          `plugin contains absolute symlink escaping root: ${entry.name}`,
        );
      }
      const resolvedTarget = resolveSymlinkTargetSync(entryPath, linkTarget);
      if (!isWithinRoot(canonicalRoot, resolvedTarget)) {
        throw new PluginValidationException(`plugin contains symlink escaping root: ${entry.name}`);
      }
      continue;
    }
    if (stat.isDirectory()) {
      walkAndVerifySymlinks(entryPath, canonicalRoot);
    }
  }
}

function resolveSymlinkTargetSync(symlinkAbs: string, linkTarget: string): string {
  try {
    return realpathSync(symlinkAbs);
  } catch (err) {
    const code = fsErrorCode(err);
    if (code === 'ELOOP') {
      throw new PluginValidationException(`plugin contains symlink loop: ${symlinkAbs}`);
    }
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      throw new PluginValidationException(`plugin contains unresolvable symlink: ${symlinkAbs}`);
    }
  }
  const parentReal = canonicalizePathSync(dirname(symlinkAbs));
  const candidate = resolve(parentReal, linkTarget);
  return canonicalizePathSync(candidate);
}

export function resolveDirectoryInsideRoot(
  root: string,
  relPath: string,
  rootLabel: string,
): string {
  const resolvedRoot = resolve(root);
  const candidate = resolve(resolvedRoot, relPath);
  const normalizedRoot = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  if (candidate !== resolvedRoot && !candidate.startsWith(normalizedRoot)) {
    throw new PluginValidationException(`path escapes ${rootLabel} root: ${relPath}`);
  }
  if (!existsSync(candidate) || !statSync(candidate).isDirectory()) {
    throw new PluginValidationException(`plugin directory not found: ${candidate}`);
  }
  const canonicalRoot = realpathSync(resolvedRoot);
  const canonicalCandidate = realpathSync(candidate);
  if (!isWithinRoot(canonicalRoot, canonicalCandidate)) {
    throw new PluginValidationException(`path escapes ${rootLabel} root: ${relPath}`);
  }
  return candidate;
}

function fsErrorCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}
