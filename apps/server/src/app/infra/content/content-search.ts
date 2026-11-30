import { basename, join } from 'node:path';
import {
  type ContentSearchFile,
  type ContentSearchMatch,
  type ContentSearchSourceResult,
  MAX_SEARCH_FILE_BYTES,
  MAX_SEARCH_LINE_CHARS,
} from '@harnesys/contracts';
import { SAFETY_NAMES } from '../../../const.ts';
import {
  ContentNotFoundException,
  ContentPathEscapeException,
  ContentSearchQueryException,
} from '../../domain/content/content.error.ts';
import type { ContentFs, ContentFsEntry } from '../../domain/content/content-fs.ts';
import type { ContentSearchOptions } from '../../domain/content/org-content.port.ts';
import { compileSearchPattern } from '../../domain/content/search-pattern.ts';
import { type GitIgnoreLayer, ignoredByLayers } from '../knowledge/knowledge-walk-ignore.ts';
import { loadIgnoreFile } from './content-ignore.ts';
import { resolveSafe } from './content-path.ts';

const BINARY_SNIFF_BYTES = 8192;
const MAX_SCANNED_ENTRIES = 50_000;
const SEARCH_TIME_BUDGET_MS = 8000;
const MAX_LINE_MATCHES = 50;

export interface SearchWalkFile {
  relPath: string;
  content: string;
}

export interface SearchWalkInput {
  fs: ContentFs;
  root: string;
  relPath: string;
  mask: string[];
  deadline: number;
  shouldStop: () => boolean;
  onFile: (file: SearchWalkFile) => Promise<void> | void;
}

interface WalkState {
  mask: Bun.Glob[];
  scanned: number;
  truncated: boolean;
}

interface WalkDirInput {
  dir: string;
  relDir: string;
  layers: GitIgnoreLayer[];
}

interface SearchState {
  total: number;
  limit: number;
  truncated: boolean;
}

export interface SearchSourceInput {
  sourceId: string;
  root: string;
  relPath: string;
  query: string;
  options: ContentSearchOptions;
}

export async function searchSourceAt(
  fs: ContentFs,
  input: SearchSourceInput,
): Promise<ContentSearchSourceResult> {
  const { sourceId, root, relPath, query, options } = input;
  const matcher = compileSearchPattern(query, options);
  const state: SearchState = { total: 0, limit: options.limit, truncated: false };
  const files: ContentSearchFile[] = [];
  const walk = await walkTextFiles({
    fs,
    root,
    relPath,
    mask: options.mask,
    deadline: Date.now() + SEARCH_TIME_BUDGET_MS,
    shouldStop: () => state.total >= state.limit,
    onFile: ({ relPath: filePath, content }) => {
      const matches = collectFileMatches(matcher, content, state);
      if (matches.length > 0) {
        files.push({ sourceId, path: filePath, name: basename(filePath), matches });
      }
    },
  });
  return {
    files,
    matchCount: state.total,
    truncated: state.truncated || walk.truncated,
  };
}

export async function walkTextFiles(input: SearchWalkInput): Promise<{ truncated: boolean }> {
  const abs = await resolveSearchRoot(input.fs, input.root, input.relPath);
  const state: WalkState = {
    mask: compileMask(input.mask),
    scanned: 0,
    truncated: false,
  };
  const rootLayer = await loadIgnoreFile(input.fs, join(input.root, '.gitignore'));
  const layers: GitIgnoreLayer[] = rootLayer ? [{ relDir: '', ig: rootLayer }] : [];
  await walkDirectory(state, input, { dir: abs, relDir: input.relPath, layers });
  return { truncated: state.truncated };
}

async function resolveSearchRoot(fs: ContentFs, root: string, relPath: string): Promise<string> {
  const abs = await resolveSafe(fs, root, relPath);
  const info = await fs.stat(abs);
  if (info === null) {
    throw new ContentNotFoundException(relPath);
  }
  if (info.type !== 'dir') {
    throw new ContentPathEscapeException('search path is not a directory');
  }
  return abs;
}

function compileMask(mask: string[]): Bun.Glob[] {
  const globs: Bun.Glob[] = [];
  for (const raw of mask) {
    const pattern = raw.trim();
    if (!pattern) {
      continue;
    }
    try {
      globs.push(new Bun.Glob(pattern));
    } catch {
      throw new ContentSearchQueryException(`invalid file mask: ${pattern}`, { mask: pattern });
    }
  }
  return globs;
}

async function walkDirectory(
  state: WalkState,
  input: SearchWalkInput,
  dir: WalkDirInput,
): Promise<void> {
  if (isDone(state, input)) {
    return;
  }
  const entries = await input.fs.readdir(dir.dir).catch(() => []);
  for (const entry of entries) {
    if (isDone(state, input)) {
      return;
    }
    if (await walkEntry(state, input, dir, entry)) {
      return;
    }
  }
}

async function walkEntry(
  state: WalkState,
  input: SearchWalkInput,
  dir: WalkDirInput,
  entry: ContentFsEntry,
): Promise<boolean> {
  if (entry.type === 'symlink') {
    return false;
  }
  state.scanned += 1;
  if (state.scanned > MAX_SCANNED_ENTRIES) {
    state.truncated = true;
    return true;
  }
  const relName = dir.relDir ? `${dir.relDir}/${entry.name}` : entry.name;
  const isDir = entry.type === 'dir';
  if (SAFETY_NAMES.has(entry.name) || ignoredByLayers(dir.layers, relName, isDir)) {
    return false;
  }
  const absPath = join(dir.dir, entry.name);
  if (isDir) {
    await walkDirectory(state, input, {
      dir: absPath,
      relDir: relName,
      layers: await childLayers(input.fs, dir.layers, absPath, relName),
    });
    return false;
  }
  if (entry.type === 'file' && matchesMask(state.mask, relName)) {
    await visitFile(input, absPath, relName);
  }
  return false;
}

async function childLayers(
  fs: ContentFs,
  layers: GitIgnoreLayer[],
  absDir: string,
  relDir: string,
): Promise<GitIgnoreLayer[]> {
  const nested = await loadIgnoreFile(fs, join(absDir, '.gitignore'));
  return nested ? [...layers, { relDir, ig: nested }] : layers;
}

function matchesMask(mask: Bun.Glob[], relPath: string): boolean {
  if (mask.length === 0) {
    return true;
  }
  const name = basename(relPath);
  return mask.some((glob) => glob.match(relPath) || glob.match(name));
}

function isDone(state: WalkState, input: SearchWalkInput): boolean {
  if (input.shouldStop() || Date.now() > input.deadline) {
    state.truncated = true;
    return true;
  }
  return false;
}

async function visitFile(input: SearchWalkInput, absPath: string, relPath: string): Promise<void> {
  const info = await input.fs.stat(absPath).catch(() => null);
  if (!info || info.size === 0 || info.size > MAX_SEARCH_FILE_BYTES) {
    return;
  }
  const bytes = await input.fs.readFile(absPath).catch(() => undefined);
  if (!bytes || isBinary(bytes)) {
    return;
  }
  await input.onFile({ relPath, content: new TextDecoder('utf-8').decode(bytes) });
}

function isBinary(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, BINARY_SNIFF_BYTES);
  for (let index = 0; index < limit; index += 1) {
    if (bytes[index] === 0) {
      return true;
    }
  }
  return false;
}

function collectFileMatches(
  matcher: RegExp,
  content: string,
  state: SearchState,
): ContentSearchMatch[] {
  const matches: ContentSearchMatch[] = [];
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const hits = matchLine(matcher, line);
    for (const hit of hits) {
      if (state.total >= state.limit) {
        state.truncated = true;
        return matches;
      }
      const clipped = clipLine(line, hit.start, hit.end);
      if (!clipped) {
        continue;
      }
      matches.push({
        line: index + 1,
        column: hit.start + 1,
        text: clipped.text,
        start: clipped.start,
        end: clipped.end,
      });
      state.total += 1;
    }
  }
  return matches;
}

interface LineHit {
  start: number;
  end: number;
}

function matchLine(matcher: RegExp, line: string): LineHit[] {
  if (line.length === 0) {
    return [];
  }
  matcher.lastIndex = 0;
  const hits: LineHit[] = [];
  let match = matcher.exec(line);
  while (match !== null && hits.length < MAX_LINE_MATCHES) {
    if (match[0].length === 0) {
      matcher.lastIndex = match.index + 1;
    } else {
      hits.push({ start: match.index, end: match.index + match[0].length });
    }
    match = matcher.exec(line);
  }
  return hits;
}

interface ClippedLine {
  text: string;
  start: number;
  end: number;
}

function clipLine(line: string, matchStart: number, matchEnd: number): ClippedLine | null {
  if (line.length <= MAX_SEARCH_LINE_CHARS) {
    return { text: line, start: matchStart, end: matchEnd };
  }
  const half = Math.floor(MAX_SEARCH_LINE_CHARS / 3);
  const from = Math.max(0, Math.min(matchStart - half, line.length - MAX_SEARCH_LINE_CHARS));
  const to = Math.min(line.length, from + MAX_SEARCH_LINE_CHARS);
  if (matchStart < from || matchEnd > to) {
    return null;
  }
  const prefix = from > 0 ? '…' : '';
  const suffix = to < line.length ? '…' : '';
  const offset = prefix.length - from;
  return {
    text: `${prefix}${line.slice(from, to)}${suffix}`,
    start: matchStart + offset,
    end: matchEnd + offset,
  };
}
