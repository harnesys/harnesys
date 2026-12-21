import type { Dirent, Stats } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { PathFilter } from './path-blocklist.ts';

export interface WalkFilesOptions {
  root: string;
  hidden: PathFilter;
  onFile: (absolute: string, relative: string) => void | Promise<void>;
  yieldEvery?: number;
}

const DEFAULT_YIELD_EVERY = 64;

export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

interface WalkState {
  hidden: PathFilter;
  onFile: (absolute: string, relative: string) => void | Promise<void>;
  yieldEvery: number;
  visited: number;
}

async function walkDir(dir: string, relativePrefix: string, state: WalkState): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    if (state.hidden(absolute)) {
      continue;
    }
    const relative = relativePrefix.length === 0 ? entry.name : `${relativePrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      await walkDir(absolute, relative, state);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    await state.onFile(absolute, relative);
    state.visited += 1;
    if (state.yieldEvery > 0 && state.visited % state.yieldEvery === 0) {
      await yieldToEventLoop();
    }
  }
}

export async function walkFiles(options: WalkFilesOptions): Promise<void> {
  let rootStat: Stats;
  try {
    rootStat = await stat(options.root);
  } catch {
    return;
  }
  const state: WalkState = {
    hidden: options.hidden,
    onFile: options.onFile,
    yieldEvery: options.yieldEvery ?? DEFAULT_YIELD_EVERY,
    visited: 0,
  };
  if (rootStat.isFile()) {
    if (!state.hidden(options.root)) {
      await state.onFile(options.root, path.basename(options.root));
    }
    return;
  }
  if (rootStat.isDirectory()) {
    await walkDir(options.root, '', state);
  }
}
