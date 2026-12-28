import type { ProjectFileEntry } from '@harnesys/studio-shared';
import { type QueryClient, type QueryKey, queryOptions } from '@tanstack/react-query';
import { projectDirname } from '@/shared/lib/project-path.ts';
import {
  listSourceDirectory,
  listSourceFilesTree,
  sourceFilesTreeQueryKey,
  worktreeFilesTreeQueryKey,
} from './files';
import { patchSourceTreeEntries, type SourceTreeChange } from './source-tree-patch';

export type { SourceTreeChange } from './source-tree-patch';

const STORAGE_PREFIX = 'harnesys.source-tree.v1:';
const TREE_STALE_TIME_MS = 60_000;
const TREE_GC_TIME_MS = 24 * 60 * 60 * 1000;
const PERSIST_DEBOUNCE_MS = 250;
const TREE_CHANGE_DEBOUNCE_MS = 120;

interface StoredTree {
  at: number;
  entries: ProjectFileEntry[];
}

function storageAvailable(): boolean {
  return typeof localStorage !== 'undefined';
}

function storageKeyFor(queryKey: QueryKey): string {
  return `${STORAGE_PREFIX}${JSON.stringify(queryKey)}`;
}

function readStoredTree(raw: string): StoredTree | null {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredTree>;
    if (
      typeof parsed.at !== 'number' ||
      !Array.isArray(parsed.entries) ||
      !parsed.entries.every(
        (entry) =>
          entry !== null &&
          typeof entry === 'object' &&
          typeof entry.name === 'string' &&
          typeof entry.path === 'string' &&
          (entry.kind === 'file' || entry.kind === 'dir'),
      )
    ) {
      return null;
    }
    return { at: parsed.at, entries: parsed.entries };
  } catch {
    return null;
  }
}

function storedTreeKeys(): string[] {
  const keys: string[] = [];
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(STORAGE_PREFIX)) {
        keys.push(key);
      }
    }
  } catch {}
  return keys;
}

/**
 * Restores persisted tree snapshots before the first render. React Query marks
 * them with their original timestamp, so stale snapshots are shown instantly
 * and revalidated in the background by the query observer.
 */
export function hydrateSourceTreeCache(queryClient: QueryClient): void {
  if (!storageAvailable()) {
    return;
  }
  for (const storageKey of storedTreeKeys()) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) {
        continue;
      }
      const stored = readStoredTree(raw);
      if (!stored) {
        localStorage.removeItem(storageKey);
        continue;
      }
      const queryKey = JSON.parse(storageKey.slice(STORAGE_PREFIX.length)) as QueryKey;
      if (!Array.isArray(queryKey)) {
        continue;
      }
      // Mark restored snapshots stale so they render immediately while the
      // query revalidates in the background.
      const updatedAt = Math.min(stored.at, Date.now() - TREE_STALE_TIME_MS);
      queryClient.setQueryData(queryKey, stored.entries, { updatedAt });
    } catch {
      try {
        localStorage.removeItem(storageKey);
      } catch {}
    }
  }
}

function evictOldestTree(storageKeyToKeep: string): boolean {
  let oldestKey: string | null = null;
  let oldestAt = Number.POSITIVE_INFINITY;
  for (const key of storedTreeKeys()) {
    if (key === storageKeyToKeep) {
      continue;
    }
    try {
      const raw = localStorage.getItem(key);
      const stored = raw ? readStoredTree(raw) : null;
      if (stored && stored.at < oldestAt) {
        oldestAt = stored.at;
        oldestKey = key;
      }
    } catch {}
  }
  if (oldestKey === null) {
    return false;
  }
  try {
    localStorage.removeItem(oldestKey);
    return true;
  } catch {
    return false;
  }
}

function writeStoredTree(storageKey: string, entries: ProjectFileEntry[]): void {
  const payload = JSON.stringify({ at: Date.now(), entries } satisfies StoredTree);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      localStorage.setItem(storageKey, payload);
      return;
    } catch {
      if (!evictOldestTree(storageKey)) {
        break;
      }
    }
  }
  // Quota exceeded even after eviction: keep running from the in-memory cache.
}

const pendingPersists = new Map<string, ReturnType<typeof setTimeout>>();

export function persistSourceTree(queryKey: QueryKey, entries: ProjectFileEntry[]): void {
  if (!storageAvailable()) {
    return;
  }
  const storageKey = storageKeyFor(queryKey);
  const existing = pendingPersists.get(storageKey);
  if (existing !== undefined) {
    clearTimeout(existing);
  }
  const timer = setTimeout(() => {
    pendingPersists.delete(storageKey);
    writeStoredTree(storageKey, entries);
  }, PERSIST_DEBOUNCE_MS);
  pendingPersists.set(storageKey, timer);
}

export function sourceFilesTreeQueryOptions(
  projectId: string,
  options?: {
    includeHidden?: boolean;
    worktreeId?: string;
  },
) {
  const includeHidden = options?.includeHidden === true;
  const worktreeId = options?.worktreeId;
  const queryKey: QueryKey = worktreeId
    ? worktreeFilesTreeQueryKey(projectId, worktreeId, includeHidden)
    : sourceFilesTreeQueryKey(projectId, includeHidden);
  return queryOptions({
    queryKey,
    queryFn: async () => {
      const entries = await listSourceFilesTree(projectId, {
        includeHidden,
        ...(worktreeId ? { worktreeId } : {}),
      });
      persistSourceTree(queryKey, entries);
      return entries;
    },
    staleTime: TREE_STALE_TIME_MS,
    gcTime: TREE_GC_TIME_MS,
  });
}

interface CachedTreeTarget {
  key: QueryKey;
  includeHidden: boolean;
}

function cachedTreeTargets(
  queryClient: QueryClient,
  projectId: string,
  worktreeId?: string,
): CachedTreeTarget[] {
  const targets: CachedTreeTarget[] = [];
  for (const includeHidden of [false, true]) {
    const key: QueryKey = worktreeId
      ? worktreeFilesTreeQueryKey(projectId, worktreeId, includeHidden)
      : sourceFilesTreeQueryKey(projectId, includeHidden);
    if (queryClient.getQueryData(key) !== undefined) {
      targets.push({ key, includeHidden });
    }
  }
  return targets;
}

/**
 * Refreshes only the parent directories affected by a set of create/delete
 * events and patches the cached flat tree instead of re-walking the source.
 */
export async function refreshSourceTreeChanges(
  queryClient: QueryClient,
  projectId: string,
  changes: readonly SourceTreeChange[],
  options?: { worktreeId?: string },
): Promise<void> {
  if (changes.length === 0) {
    return;
  }
  const worktreeId = options?.worktreeId;
  const dirs = [...new Set(changes.map((change) => projectDirname(change.path)))];
  const targets = cachedTreeTargets(queryClient, projectId, worktreeId);
  await Promise.all(
    targets.map(async (target) => {
      try {
        const listings = new Map<string, ProjectFileEntry[]>();
        await Promise.all(
          dirs.map(async (dir) => {
            const entries = await listSourceDirectory(projectId, dir, {
              includeHidden: target.includeHidden,
              ...(worktreeId ? { worktreeId } : {}),
            });
            listings.set(dir, entries);
          }),
        );
        const previous = queryClient.getQueryData<ProjectFileEntry[]>(target.key);
        if (previous === undefined) {
          return;
        }
        const next = patchSourceTreeEntries(previous, changes, listings);
        queryClient.setQueryData(target.key, next);
        persistSourceTree(target.key, next);
      } catch {
        await queryClient.invalidateQueries({ queryKey: target.key, exact: true });
      }
    }),
  );
}

interface QueuedSourceChanges {
  queryClient: QueryClient;
  changes: SourceTreeChange[];
  timer: ReturnType<typeof setTimeout>;
}

const queuedSourceChanges = new Map<string, QueuedSourceChanges>();

export function queueSourceTreeChange(
  queryClient: QueryClient,
  projectId: string,
  change: SourceTreeChange,
): void {
  const existing = queuedSourceChanges.get(projectId);
  if (existing !== undefined) {
    existing.queryClient = queryClient;
    existing.changes.push(change);
    return;
  }
  const queued: QueuedSourceChanges = {
    queryClient,
    changes: [change],
    timer: setTimeout(() => {
      queuedSourceChanges.delete(projectId);
      void refreshSourceTreeChanges(queued.queryClient, projectId, queued.changes);
    }, TREE_CHANGE_DEBOUNCE_MS),
  };
  queuedSourceChanges.set(projectId, queued);
}

export function clearSourceTreeCache(): void {
  for (const timer of pendingPersists.values()) {
    clearTimeout(timer);
  }
  pendingPersists.clear();
  for (const queued of queuedSourceChanges.values()) {
    clearTimeout(queued.timer);
  }
  queuedSourceChanges.clear();
  if (!storageAvailable()) {
    return;
  }
  for (const key of storedTreeKeys()) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
}
