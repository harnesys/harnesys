import type { Dirent } from 'node:fs';
import { lstat, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProjectFileEvent, ProjectFileEventKind } from '@harnesys/studio-shared';
import { SAFETY_NAMES } from '../../../const.ts';
import { KnownPaths, parentDir, scanKnownPaths } from './files-watcher-known.ts';

export type RawEventType = 'change' | 'rename';

export interface WatchContext {
  projectPath: string;
  known: KnownPaths;
  closed: boolean;
}

interface RescanResult {
  created: number;
  changed: number;
  deleted: number;
}

interface FileCandidate {
  relPath: string;
  absPath: string;
}

export async function processBatch(
  state: WatchContext,
  batch: Map<string, RawEventType>,
): Promise<{ events: ProjectFileEvent[]; needsTreeScan: boolean }> {
  const events: ProjectFileEvent[] = [];
  const dirs = new Set<string>();
  let needsTreeScan = false;
  for (const [relPath, rawType] of batch) {
    if (state.closed) {
      break;
    }
    await collectDirectPath(state, relPath, rawType, events, dirs);
  }
  const rescanned = new Set<string>();
  for (const dir of dirs) {
    if (state.closed) {
      break;
    }
    const target = await existingAncestor(state, dir);
    if (target === null || rescanned.has(target)) {
      continue;
    }
    rescanned.add(target);
    const result = await rescanDir(state, target, events);
    if (result && result.created === 0 && result.changed === 0 && result.deleted > 0) {
      needsTreeScan = true;
    }
  }
  return { events, needsTreeScan };
}

export async function rescanTree(state: WatchContext): Promise<ProjectFileEvent[]> {
  if (state.closed) {
    return [];
  }
  const fresh = await scanKnownPaths(state.projectPath, SAFETY_NAMES);
  if (state.closed) {
    return [];
  }
  const events: ProjectFileEvent[] = [];
  for (const [relPath, entry] of fresh.all()) {
    const current = state.known.get(relPath);
    if (!current) {
      state.known.set(relPath, entry);
      events.push(eventFromPath('create', relPath));
      continue;
    }
    if (current.kind !== entry.kind) {
      state.known.set(relPath, entry);
      events.push(eventFromPath('create', relPath));
      continue;
    }
    if (
      entry.kind === 'file' &&
      (current.mtimeMs !== entry.mtimeMs || current.size !== entry.size)
    ) {
      state.known.set(relPath, entry);
      events.push(eventFromPath('change', relPath));
    }
  }
  return events;
}

async function collectDirectPath(
  state: WatchContext,
  relPath: string,
  rawType: RawEventType,
  events: ProjectFileEvent[],
  dirs: Set<string>,
): Promise<void> {
  const info = await lstat(join(state.projectPath, relPath)).catch(() => null);
  if (!info || info.isDirectory()) {
    dirs.add(parentDir(relPath));
    return;
  }
  const existing = state.known.get(relPath);
  state.known.set(relPath, { kind: 'file', mtimeMs: info.mtimeMs, size: info.size });
  events.push(eventFromPath(!existing && rawType === 'rename' ? 'create' : 'change', relPath));
}

async function existingAncestor(state: WatchContext, relDir: string): Promise<string | null> {
  let current = relDir;
  while (current !== '') {
    const exists = await stat(join(state.projectPath, current))
      .then(() => true)
      .catch(() => false);
    if (!exists) {
      current = parentDir(current);
      continue;
    }
    return current;
  }
  const rootExists = await stat(state.projectPath)
    .then(() => true)
    .catch(() => false);
  return rootExists ? '' : null;
}

async function rescanDir(
  state: WatchContext,
  relDir: string,
  events: ProjectFileEvent[],
): Promise<RescanResult | null> {
  const absDir = relDir ? join(state.projectPath, relDir) : state.projectPath;
  let items: Dirent[] = [];
  try {
    items = (await readdir(absDir, {
      withFileTypes: true,
      encoding: 'utf8',
    })) as Dirent[];
  } catch {
    return null;
  }
  const seen = new Set<string>();
  const files: FileCandidate[] = [];
  let created = 0;
  let changed = 0;
  for (const item of items) {
    const name = String(item.name);
    if (SAFETY_NAMES.has(name)) {
      continue;
    }
    const relPath = relDir ? `${relDir}/${name}` : name;
    seen.add(relPath);
    if (item.isDirectory()) {
      const counts = await syncDirectoryEntry(state, relPath, events);
      created += counts.created;
      changed += counts.changed;
    } else {
      files.push({ relPath, absPath: join(absDir, name) });
    }
  }
  const fileCounts = await syncFiles(state, files, events);
  created += fileCounts.created;
  changed += fileCounts.changed;
  const deleted = collectMissing(state, relDir, seen, events);
  return { created, changed, deleted };
}

async function syncDirectoryEntry(
  state: WatchContext,
  relPath: string,
  events: ProjectFileEvent[],
): Promise<{ created: number; changed: number }> {
  const existing = state.known.get(relPath);
  if (existing?.kind === 'dir') {
    return { created: 0, changed: 0 };
  }
  state.known.set(relPath, { kind: 'dir' });
  events.push(eventFromPath(existing ? 'change' : 'create', relPath));
  const children = await collectNewDir(state, relPath, events);
  return existing ? { created: children, changed: 1 } : { created: 1 + children, changed: 0 };
}

async function syncFiles(
  state: WatchContext,
  files: FileCandidate[],
  events: ProjectFileEvent[],
): Promise<{ created: number; changed: number }> {
  const stats = await Promise.all(
    files.map(async (file) => ({
      file,
      info: await stat(file.absPath).catch(() => null),
    })),
  );
  let created = 0;
  let changed = 0;
  for (const { file, info } of stats) {
    if (!info) {
      continue;
    }
    const existing = state.known.get(file.relPath);
    if (existing?.kind === 'file') {
      if (existing.mtimeMs !== info.mtimeMs || existing.size !== info.size) {
        state.known.set(file.relPath, {
          kind: 'file',
          mtimeMs: info.mtimeMs,
          size: info.size,
        });
        events.push(eventFromPath('change', file.relPath));
        changed += 1;
      }
      continue;
    }
    state.known.set(file.relPath, {
      kind: 'file',
      mtimeMs: info.mtimeMs,
      size: info.size,
    });
    events.push(eventFromPath(existing ? 'change' : 'create', file.relPath));
    if (existing) {
      changed += 1;
    } else {
      created += 1;
    }
  }
  return { created, changed };
}

function collectMissing(
  state: WatchContext,
  relDir: string,
  seen: Set<string>,
  events: ProjectFileEvent[],
): number {
  let deleted = 0;
  for (const [knownPath, entry] of state.known.childEntries(relDir)) {
    if (seen.has(knownPath)) {
      continue;
    }
    const removed = entry.kind === 'dir' ? state.known.deleteSubtree(knownPath) : [knownPath];
    if (entry.kind !== 'dir') {
      state.known.delete(knownPath);
    }
    for (const path of removed) {
      events.push(eventFromPath('delete', path));
      deleted += 1;
    }
  }
  return deleted;
}

async function collectNewDir(
  state: WatchContext,
  relDir: string,
  events: ProjectFileEvent[],
): Promise<number> {
  let items: Dirent[] = [];
  try {
    items = (await readdir(join(state.projectPath, relDir), {
      withFileTypes: true,
      encoding: 'utf8',
    })) as Dirent[];
  } catch {
    return 0;
  }
  const files: FileCandidate[] = [];
  const dirs: string[] = [];
  let created = 0;
  for (const item of items) {
    const name = String(item.name);
    if (SAFETY_NAMES.has(name)) {
      continue;
    }
    const relPath = `${relDir}/${name}`;
    if (item.isDirectory()) {
      state.known.set(relPath, { kind: 'dir' });
      events.push(eventFromPath('create', relPath));
      created += 1;
      dirs.push(relPath);
    } else {
      files.push({ relPath, absPath: join(state.projectPath, relDir, name) });
    }
  }
  const stats = await Promise.all(
    files.map(async (file) => ({
      file,
      info: await stat(file.absPath).catch(() => null),
    })),
  );
  for (const { file, info } of stats) {
    state.known.set(file.relPath, {
      kind: 'file',
      ...(info ? { mtimeMs: info.mtimeMs, size: info.size } : {}),
    });
    events.push(eventFromPath('create', file.relPath));
    created += 1;
  }
  for (const dir of dirs) {
    created += await collectNewDir(state, dir, events);
  }
  return created;
}

function eventFromPath(kind: ProjectFileEventKind, relPath: string): ProjectFileEvent {
  const lastSlash = relPath.lastIndexOf('/');
  return {
    kind,
    dir: lastSlash >= 0 ? relPath.slice(0, lastSlash) : '',
    name: lastSlash >= 0 ? relPath.slice(lastSlash + 1) : relPath,
  };
}
