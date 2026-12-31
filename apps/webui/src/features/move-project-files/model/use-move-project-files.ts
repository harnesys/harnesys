import type { ProjectMoveItem } from '@harnesys/studio-shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { rememberProjectMoves, useIdeStore } from '@/features/ide';
import { moveProjectFiles, projectEntryExists } from '@/shared/api/files';
import { gitFileStatusQueryKey, gitStatusQueryKey } from '@/shared/api/git';
import { refreshSourceTreeChanges } from '@/shared/api/source-tree-cache';
import { useOrgId } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { normalizeProjectPath, remapProjectPath } from '@/shared/lib/project-path.ts';
import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';

export interface MoveFilesOptions {
  confirmReplace?: boolean;
}

interface MoveFilesVariables {
  items: ProjectMoveItem[];
  overwrite?: boolean;
}

function migrateFileContentQueries(
  qc: ReturnType<typeof useQueryClient>,
  projectId: string,
  moves: ProjectMoveItem[],
  worktreeId?: string,
): void {
  const entries = qc.getQueriesData<string>({ queryKey: ['source-file-content', projectId] });
  for (const [key, data] of entries) {
    const path = key[2];
    const scope = key.length > 3 ? key[3] : '';
    if (typeof path !== 'string' || data === undefined) {
      continue;
    }
    if ((worktreeId ?? '') !== (typeof scope === 'string' ? scope : '')) {
      continue;
    }
    const current = normalizeProjectPath(path);
    const next = remapProjectPath(current, moves);
    if (next === current) {
      continue;
    }
    qc.setQueryData(['source-file-content', projectId, next, worktreeId ?? ''], data);
    qc.removeQueries({ queryKey: key, exact: true });
  }
}
function navigateIfFocusMoved(args: {
  navigate: ReturnType<typeof useNavigate>;
  orgId: string | null;
  pathname: string;
  projectId: string;
  moves: ProjectMoveItem[];
}): void {
  const { navigate, orgId, pathname, projectId, moves } = args;
  if (!orgId) {
    return;
  }
  const filePrefix = `/o/${orgId}/${projectId}/file/`;
  const diffPrefix = `/o/${orgId}/${projectId}/diff/`;
  let kind: 'file' | 'diff' | null = null;
  if (pathname.startsWith(filePrefix)) {
    kind = 'file';
  } else if (pathname.startsWith(diffPrefix)) {
    kind = 'diff';
  }
  if (!kind) {
    return;
  }
  const prefix = kind === 'file' ? filePrefix : diffPrefix;
  const current = normalizeProjectPath(decodeURIComponent(pathname.slice(prefix.length)));
  const next = remapProjectPath(current, moves);
  if (next === current) {
    return;
  }
  const to =
    kind === 'file'
      ? studioPath.file(orgId, projectId, next)
      : studioPath.diff(orgId, projectId, next);
  void navigate(to, { replace: true });
}
function describeConflicts(paths: string[]): string {
  const shown = paths.slice(0, 3).join(', ');
  return paths.length > 3 ? `${shown} and ${paths.length - 3} more` : shown;
}

async function confirmReplacement(conflicts: string[]): Promise<boolean> {
  const multiple = conflicts.length > 1;
  return alert.confirm({
    title: multiple ? `Replace ${conflicts.length} existing items?` : 'Replace existing item?',
    description: `${describeConflicts(conflicts)} already ${
      multiple ? 'exist' : 'exists'
    } at the destination. Replacing overwrites ${multiple ? 'them' : 'it'}.`,
    confirmText: 'Replace',
    variant: 'destructive',
    testId: 'files-replace-dialog',
  });
}

export function useMoveProjectFiles(projectId: string, worktreeId?: string) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const orgId = useOrgId();
  const location = useLocation();
  const mutation = useMutation({
    mutationFn: ({ items, overwrite }: MoveFilesVariables) =>
      moveProjectFiles(projectId, items, worktreeId, overwrite),
    onSuccess: (result) => {
      const moved = result.moved;
      if (!worktreeId) {
        rememberProjectMoves(projectId, moved);
      }
      useIdeStore.getState().remapPaths(projectId, moved, worktreeId);
      migrateFileContentQueries(qc, projectId, moved, worktreeId);
      if (!worktreeId) {
        navigateIfFocusMoved({
          navigate,
          orgId,
          pathname: location.pathname,
          projectId,
          moves: moved,
        });
      }
      void refreshSourceTreeChanges(
        qc,
        projectId,
        moved.flatMap((item) => [
          { kind: 'delete' as const, path: item.from },
          { kind: 'create' as const, path: item.to },
        ]),
        worktreeId ? { worktreeId } : undefined,
      );
      void qc.invalidateQueries({ queryKey: gitFileStatusQueryKey(projectId) });
      void qc.invalidateQueries({ queryKey: gitStatusQueryKey(projectId) });
      void qc.invalidateQueries({ queryKey: ['projects', projectId, 'git', 'file-status'] });
    },
    onError: (err: unknown) => {
      toast.add({
        title: 'Move failed',
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    },
  });
  const { mutate } = mutation;
  const moveFiles = useCallback(
    (items: ProjectMoveItem[], options?: MoveFilesOptions) => {
      if (!options?.confirmReplace) {
        mutate({ items });
        return;
      }
      void (async () => {
        let conflicts: string[];
        try {
          const exists = await Promise.all(
            items.map((item) => projectEntryExists(projectId, item.to, worktreeId)),
          );
          conflicts = items.filter((_item, index) => exists[index]).map((item) => item.to);
        } catch {
          mutate({ items });
          return;
        }
        if (conflicts.length === 0) {
          mutate({ items });
          return;
        }
        if (!(await confirmReplacement(conflicts))) {
          return;
        }
        mutate({ items, overwrite: true });
      })();
    },
    [mutate, projectId, worktreeId],
  );
  return { ...mutation, moveFiles };
}
