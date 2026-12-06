import { join } from 'node:path';
import type { ContentEntry, ContentTreeResult } from '@harnesys/contracts';
import { MAX_TREE_ENTRIES } from '@harnesys/contracts';
import { SAFETY_NAMES } from '../../../const.ts';
import {
  ContentNotFoundException,
  ContentPathEscapeException,
} from '../../domain/content/content.error.ts';
import type { ContentFs, ContentFsStat } from '../../domain/content/content-fs.ts';
import { type GitIgnoreLayer, ignoredByLayers } from '../knowledge/knowledge-walk-ignore.ts';
import { loadIgnoreLayer } from './content-ignore.ts';
import { resolveSafe, toRel } from './content-path.ts';

export async function listTreeAt(
  fs: ContentFs,
  root: string,
  relPath: string,
  options?: { includeIgnored?: boolean; depth?: number },
): Promise<ContentTreeResult> {
  const abs = await resolveSafe(fs, root, relPath);
  const st = await fs.stat(abs);
  if (st === null) {
    throw new ContentNotFoundException(relPath);
  }
  if (st.type !== 'dir') {
    throw new ContentPathEscapeException('tree path is not a directory');
  }
  const entries: ContentEntry[] = [];
  const truncated = await walk(
    {
      fs,
      root,
      out: entries,
      layers: await gitLayersForRoot(fs, root, relPath),
      realDirs: [],
      includeIgnored: options?.includeIgnored === true,
      maxDepth: options?.depth,
    },
    abs,
    relPath,
    1,
  );
  return { entries, truncated };
}

async function gitLayersForRoot(
  fs: ContentFs,
  root: string,
  relPath: string,
): Promise<GitIgnoreLayer[]> {
  const layers: GitIgnoreLayer[] = [];
  const rootLayer = await loadIgnoreLayer(fs, root, '');
  if (rootLayer) {
    layers.push(rootLayer);
  }
  if (!relPath) {
    return layers;
  }
  const parts = relPath.split('/');
  let acc = '';
  let accAbs = root;
  for (const part of parts) {
    accAbs = join(accAbs, part);
    acc = acc ? `${acc}/${part}` : part;
    const layer = await loadIgnoreLayer(fs, accAbs, acc);
    if (layer) {
      layers.push(layer);
    }
  }
  return layers;
}

interface WalkContext {
  fs: ContentFs;
  root: string;
  out: ContentEntry[];
  layers: GitIgnoreLayer[];
  realDirs: string[];
  includeIgnored?: boolean;
  maxDepth?: number;
}

async function walk(
  ctx: WalkContext,
  dir: string,
  relDir: string,
  level: number,
): Promise<boolean> {
  const real = await realDirOrNull(ctx.fs, dir);
  if (real === null || ctx.realDirs.includes(real)) {
    return false;
  }
  const entries = await ctx.fs.readdir(dir).catch(() => []);
  for (const entry of entries) {
    if (ctx.out.length >= MAX_TREE_ENTRIES) {
      return true;
    }
    if (
      await walkEntry({ ...ctx, realDirs: [...ctx.realDirs, real] }, dir, entry.name, relDir, level)
    ) {
      return true;
    }
  }
  return false;
}

async function walkEntry(
  ctx: WalkContext,
  dir: string,
  name: string,
  relDir: string,
  level: number,
): Promise<boolean> {
  const abs = join(dir, name);
  const st = await ctx.fs.stat(abs).catch(() => null);
  return st !== null && (await walkStatEntry({ ...ctx, dir: abs, name }, st, relDir, level));
}

interface WalkEntry {
  dir: string;
  name: string;
}

async function walkStatEntry(
  ctx: WalkEntry & WalkContext,
  st: ContentFsStat,
  relDir: string,
  level: number,
): Promise<boolean> {
  const abs = ctx.dir;
  const name = ctx.name;
  const isDir = st.type === 'dir';
  const path = toRel(ctx.root, abs);
  const relName = relDir ? `${relDir}/${name}` : name;
  const ignored = SAFETY_NAMES.has(name) || ignoredByLayers(ctx.layers, relName, isDir);
  if (ignored && !ctx.includeIgnored) {
    return false;
  }
  if (ignored) {
    if (isDir) {
      ctx.out.push({ name, path, type: 'dir', mtime: mtimeIso(st), ignored: true });
      return false;
    }
    if (st.type === 'file') {
      ctx.out.push({
        name,
        path,
        type: 'file',
        size: st.size,
        mtime: mtimeIso(st),
        ignored: true,
      });
    }
    return false;
  }
  if (!isDir) {
    if (st.type === 'file') {
      ctx.out.push({
        name,
        path,
        type: 'file',
        size: st.size,
        mtime: mtimeIso(st),
      });
    }
    return false;
  }
  ctx.out.push({ name, path, type: 'dir', mtime: mtimeIso(st) });
  if (ctx.maxDepth !== undefined && level >= ctx.maxDepth) {
    return false;
  }
  const nested = await loadIgnoreLayer(ctx.fs, abs, path);
  return await walk(
    {
      fs: ctx.fs,
      root: ctx.root,
      out: ctx.out,
      layers: nested ? [...ctx.layers, nested] : ctx.layers,
      realDirs: ctx.realDirs,
    },
    abs,
    path,
    level + 1,
  );
}

function mtimeIso(st: ContentFsStat): string {
  return new Date(st.mtimeMs).toISOString();
}

async function realDirOrNull(fs: ContentFs, dir: string): Promise<string | null> {
  try {
    return await fs.realpath(dir);
  } catch {
    return null;
  }
}
