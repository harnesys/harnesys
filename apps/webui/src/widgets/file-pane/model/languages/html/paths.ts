import { listSourceFiles } from '@/shared/api/files';
import { basenamePath, dirnamePath, resolveRelativePath } from '../path-utils';
import type { LanguageLinkMatch, LanguageLinkSupport } from '../types';

const ATTRIBUTE_RE = /(?:^|\s)(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const EXTERNAL_RE = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/)/;
const resolveCache = new Map<string, string>();

export function findHtmlPathMatches(line: string): LanguageLinkMatch[] {
  const matches: LanguageLinkMatch[] = [];
  for (const match of line.matchAll(ATTRIBUTE_RE)) {
    const raw = match[1] ?? match[2] ?? '';
    if (raw === '' || match.index === undefined) {
      continue;
    }
    const start = match.index + match[0].length - 1 - raw.length;
    matches.push({ raw, startColumn: start + 1, endColumn: start + raw.length + 1 });
  }
  return matches;
}

function withoutSuffix(raw: string): string {
  const hash = raw.indexOf('#');
  const head = hash === -1 ? raw : raw.slice(0, hash);
  const query = head.indexOf('?');
  return (query === -1 ? head : head.slice(0, query)).trim();
}

function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function htmlPathCandidates(fromFile: string, raw: string): string[] {
  const clean = withoutSuffix(raw);
  if (clean === '' || EXTERNAL_RE.test(clean)) {
    return [];
  }
  const decoded = decodePath(clean);
  if (!decoded.startsWith('/')) {
    const resolved = resolveRelativePath(fromFile, decoded);
    return resolved === '' ? [] : [resolved];
  }
  const target = resolveRelativePath('', decoded.replace(/^\/+/, ''));
  if (target === '') {
    return [];
  }
  const base = dirnamePath(fromFile);
  const segments = base === '' ? [] : base.split('/');
  const candidates: string[] = [];
  const seen = new Set<string>();
  const add = (value: string) => {
    if (value !== '' && !seen.has(value)) {
      seen.add(value);
      candidates.push(value);
    }
  };
  for (let depth = segments.length; depth >= 0; depth -= 1) {
    const ancestor = segments.slice(0, depth).join('/');
    const prefix = ancestor === '' ? '' : `${ancestor}/`;
    add(`${prefix}${target}`);
    add(`${prefix}public/${target}`);
  }
  return candidates;
}

async function isProjectFile(projectId: string, path: string): Promise<boolean> {
  try {
    const entries = await listSourceFiles(projectId, dirnamePath(path), { depth: 1 });
    return entries.some(
      (entry) => entry.kind === 'file' && entry.path === path && entry.name === basenamePath(path),
    );
  } catch {
    return false;
  }
}

async function resolveHtmlPathToProjectPath(
  projectId: string,
  fromFile: string,
  raw: string,
): Promise<string | null> {
  const cacheKey = `${projectId}\0${fromFile}\0${raw}`;
  const cached = resolveCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  for (const candidate of htmlPathCandidates(fromFile, raw)) {
    if (await isProjectFile(projectId, candidate)) {
      resolveCache.set(cacheKey, candidate);
      return candidate;
    }
  }
  return null;
}

export const htmlPathLinks: LanguageLinkSupport = {
  findMatches: findHtmlPathMatches,
  resolveTarget: (context, match) =>
    resolveHtmlPathToProjectPath(context.projectId, context.filePath, match.raw),
};
