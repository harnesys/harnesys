import { listSourceFiles } from '@/shared/api/files';
import { basenamePath, dirnamePath, resolveRelativePath } from '../path-utils';
import type { LanguageLinkMatch, LanguageLinkSupport } from '../types';

const IMPORT_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.css',
  '.scss',
  '.md',
] as const;
const RELATIVE_SPEC_RE = /(['"])(\.\.?\/[^'"]*)\1/g;
const resolveCache = new Map<string, string | null>();

function hasFileExtension(path: string): boolean {
  const name = basenamePath(path);
  const dot = name.lastIndexOf('.');
  return dot > 0;
}

function preferredExtension(fromFile: string): string | null {
  const name = basenamePath(fromFile);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return null;
  }
  return name.slice(dot);
}

export function expandImportCandidates(resolved: string, fromFile: string): string[] {
  if (hasFileExtension(resolved)) {
    return [resolved];
  }
  const preferred = preferredExtension(fromFile);
  const extensions = preferred
    ? [preferred, ...IMPORT_EXTENSIONS.filter((extension) => extension !== preferred)]
    : [...IMPORT_EXTENSIONS];
  const candidates: string[] = [];
  for (const extension of extensions) {
    candidates.push(`${resolved}${extension}`);
  }
  for (const extension of extensions) {
    candidates.push(`${resolved}/index${extension}`);
  }
  return candidates;
}

async function firstExistingFile(projectId: string, candidates: string[]): Promise<string | null> {
  const dirs = new Map<string, string[]>();
  for (const candidate of candidates) {
    const dir = dirnamePath(candidate);
    const list = dirs.get(dir);
    if (list) {
      list.push(candidate);
    } else {
      dirs.set(dir, [candidate]);
    }
  }
  const existingByDir = new Map<string, Set<string>>();
  for (const dir of dirs.keys()) {
    try {
      const entries = await listSourceFiles(projectId, dir);
      existingByDir.set(
        dir,
        new Set(entries.filter((entry) => entry.kind === 'file').map((entry) => entry.name)),
      );
    } catch {
      existingByDir.set(dir, new Set());
    }
  }
  for (const candidate of candidates) {
    const names = existingByDir.get(dirnamePath(candidate));
    if (names?.has(basenamePath(candidate))) {
      return candidate;
    }
  }
  return null;
}

async function resolveImportToProjectPath(
  projectId: string,
  fromFile: string,
  spec: string,
): Promise<string | null> {
  if (!(spec.startsWith('./') || spec.startsWith('../'))) {
    return null;
  }
  const cacheKey = `${projectId}\0${fromFile}\0${spec}`;
  if (resolveCache.has(cacheKey)) {
    return resolveCache.get(cacheKey) ?? null;
  }
  const resolved = resolveRelativePath(fromFile, spec);
  const candidates = expandImportCandidates(resolved, fromFile);
  const found = await firstExistingFile(projectId, candidates);
  if (found) {
    resolveCache.set(cacheKey, found);
  }
  return found;
}

export function findTsImportSpecs(line: string): LanguageLinkMatch[] {
  const matches: LanguageLinkMatch[] = [];
  for (const match of line.matchAll(RELATIVE_SPEC_RE)) {
    const raw = match[2];
    if (!raw || match.index === undefined) {
      continue;
    }
    matches.push({
      raw,
      startColumn: match.index + 1,
      endColumn: match.index + match[0].length + 1,
    });
  }
  return matches;
}

export const tsImportLinks: LanguageLinkSupport = {
  findMatches: findTsImportSpecs,
  resolveTarget: (context, match) =>
    resolveImportToProjectPath(context.projectId, context.filePath, match.raw),
};
