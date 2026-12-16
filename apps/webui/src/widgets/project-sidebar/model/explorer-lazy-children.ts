import type { ProjectFileEntry } from '@harnesys/studio-shared';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { listSourceFiles } from '@/shared/api/files';
import { parentDir } from './file-tree-index';
export interface LazyChildrenState {
  fetched: Set<string>;
  roots: Set<string>;
  inFlight: Set<string>;
}
export function createLazyChildrenState(): LazyChildrenState {
  return { fetched: new Set(), roots: new Set(), inFlight: new Set() };
}
export function ensurePrunedChildren(args: {
  qc: QueryClient;
  treeKey: QueryKey;
  projectId: string;
  dirPath: string;
  state: LazyChildrenState;
  worktreeId?: string;
}): void {
  const { qc, treeKey, projectId, dirPath, state, worktreeId } = args;
  const cached = qc.getQueryData<ProjectFileEntry[]>(treeKey) ?? [];
  const entry = cached.find((item) => item.path === dirPath);
  if (entry?.kind !== 'dir') {
    return;
  }
  if (cached.some((item) => parentDir(item.path) === dirPath)) {
    return;
  }
  const underLazyRoot = [...state.roots].some(
    (root) => dirPath === root || dirPath.startsWith(`${root}/`),
  );
  if (entry.pruned !== true) {
    if (state.fetched.has(dirPath) || !underLazyRoot) {
      return;
    }
  }
  if (state.inFlight.has(dirPath)) {
    return;
  }
  state.fetched.add(dirPath);
  state.inFlight.add(dirPath);
  const includeIgnored = entry.ignored === true;
  void listSourceFiles(projectId, dirPath, { includeIgnored, depth: 1, worktreeId })
    .then((fetched) => {
      qc.setQueryData<ProjectFileEntry[]>(treeKey, (old) => {
        const prev = old ?? [];
        const seen = new Set(prev.map((item) => item.path));
        const merged = prev.map((item) =>
          item.path === dirPath ? { ...item, pruned: false } : item,
        );
        for (const item of fetched) {
          if (!seen.has(item.path)) {
            seen.add(item.path);
            merged.push(item);
          }
        }
        return merged;
      });
      state.roots.add(dirPath);
    })
    .catch(() => {
      state.fetched.delete(dirPath);
    })
    .finally(() => {
      state.inFlight.delete(dirPath);
    });
}
