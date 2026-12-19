import type { ProjectFileEntry } from '@harnesys/studio-shared';
import { getActiveOrgId } from './active-org';
import { ApiError } from './client';
import { type ContentEntry, type ContentTreeResponse, listContentTree } from './content';

function requireOrgId(): string {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active organization');
  }
  return orgId;
}

function toEntry(entry: ContentEntry, pruned = false): ProjectFileEntry {
  return {
    name: entry.name,
    kind: entry.type,
    path: entry.path,
    size: entry.size,
    modifiedAt: entry.mtime,
    ...(pruned ? { pruned: true } : {}),
    ...(entry.ignored ? { ignored: true } : {}),
  };
}

export function sourceFilesTreeQueryKey(
  projectId: string,
  includeHidden?: undefined,
): readonly ['sources', string, 'files-tree'];
export function sourceFilesTreeQueryKey(
  projectId: string,
  includeHidden: boolean,
): readonly ['sources', string, 'files-tree', 'hidden' | 'visible'];
export function sourceFilesTreeQueryKey(projectId: string, includeHidden?: boolean) {
  return includeHidden === undefined
    ? (['sources', projectId, 'files-tree'] as const)
    : (['sources', projectId, 'files-tree', includeHidden ? 'hidden' : 'visible'] as const);
}

export function worktreeFilesTreeQueryKey(
  projectId: string,
  worktreeId: string,
  includeHidden?: boolean,
) {
  return includeHidden === undefined
    ? (['sources', projectId, 'worktrees', worktreeId, 'files-tree'] as const)
    : ([
        'sources',
        projectId,
        'worktrees',
        worktreeId,
        'files-tree',
        includeHidden ? 'hidden' : 'visible',
      ] as const);
}

export async function listSourceFilesTree(
  projectId: string,
  options?: {
    includeHidden?: boolean;
    worktreeId?: string;
  },
): Promise<ProjectFileEntry[]> {
  const orgId = requireOrgId();
  let tree: ContentTreeResponse;
  try {
    tree = await listContentTree(orgId, projectId, '', {
      worktreeId: options?.worktreeId,
      includeIgnored: options?.includeHidden === true,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return [];
    }
    throw error;
  }
  return (
    tree.entries
      .filter((entry) => options?.includeHidden || !entry.name.startsWith('.'))
      // The walk never recurses into ignored dirs, so their children must lazy-load.
      .map((entry) => toEntry(entry, entry.type === 'dir' && entry.ignored === true))
  );
}

export async function listSourceDirectory(
  projectId: string,
  dirPath: string,
  options?: {
    includeHidden?: boolean;
    worktreeId?: string;
  },
): Promise<ProjectFileEntry[]> {
  const orgId = requireOrgId();
  let tree: ContentTreeResponse;
  try {
    tree = await listContentTree(orgId, projectId, dirPath, {
      worktreeId: options?.worktreeId,
      includeIgnored: options?.includeHidden === true,
      depth: 1,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return [];
    }
    throw error;
  }
  return (
    tree.entries
      .filter((entry) => options?.includeHidden === true || !entry.name.startsWith('.'))
      // Depth-limited listings never include grandchildren: mark directories as
      // pruned so expanding a newly discovered folder lazy-loads its children.
      .map((entry) => toEntry(entry, entry.type === 'dir'))
  );
}
