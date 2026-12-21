import path from 'node:path';
import {
  PROJECT_META_DIR,
  SENSITIVE_ENV_PATH_PATTERNS,
  SENSITIVE_PATH_PATTERNS,
} from '../../constants.ts';
import { loadGitignore } from './gitignore.ts';
export type PathFilter = (absolutePath: string) => boolean;
export type SensitivePathKind = 'env' | 'secret';
export function isPathBlocked(absolutePath: string, blocklist: readonly string[]): boolean {
  return firstBlockingPattern(absolutePath, blocklist) !== undefined;
}
export function sensitivePathKind(
  absolutePath: string,
  patterns: readonly string[] = SENSITIVE_PATH_PATTERNS,
): SensitivePathKind | undefined {
  const blocking = firstBlockingPattern(absolutePath, patterns);
  if (blocking === undefined) {
    return undefined;
  }
  return SENSITIVE_ENV_PATH_PATTERNS.includes(blocking) ? 'env' : 'secret';
}
export async function createSearchFilter(
  workdir: string,
  blocklist: readonly string[],
): Promise<PathFilter> {
  const ignore = await loadGitignore(workdir);
  return (absolutePath) => {
    if (isProjectMetaPath(workdir, absolutePath)) {
      return isPathBlocked(absolutePath, blocklist);
    }
    return isPathBlocked(absolutePath, blocklist) || ignore.ignores(absolutePath);
  };
}
export function isProjectMetaPath(workdir: string, absolutePath: string): boolean {
  const relative = path.relative(workdir, absolutePath).split(path.sep).join('/');
  return relative === PROJECT_META_DIR || relative.startsWith(`${PROJECT_META_DIR}/`);
}
export function firstBlockingPattern(
  absolutePath: string,
  blocklist: readonly string[],
): string | undefined {
  const normalized = path.resolve(absolutePath);
  for (const pattern of blocklist) {
    if (matchesPattern(normalized, pattern)) {
      return pattern;
    }
  }
  return undefined;
}
const globCache = new Map<string, Bun.Glob>();
function globOf(pattern: string): Bun.Glob {
  const cached = globCache.get(pattern);
  if (cached !== undefined) {
    return cached;
  }
  const glob = new Bun.Glob(pattern);
  globCache.set(pattern, glob);
  return glob;
}
function matchesPattern(absolutePath: string, pattern: string): boolean {
  const trimmed = pattern.trim();
  if (trimmed.length === 0) {
    return false;
  }
  const hasMagic = trimmed.includes('*') || trimmed.includes('?') || trimmed.includes('[');
  const hasSlash = trimmed.includes('/');
  if (!hasMagic && !hasSlash) {
    return absolutePath.split('/').includes(trimmed);
  }
  const relative = absolutePath.startsWith('/') ? absolutePath.slice(1) : absolutePath;
  return globOf(trimmed).match(relative);
}
