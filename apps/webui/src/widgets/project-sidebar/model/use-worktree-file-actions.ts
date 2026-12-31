import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useIdeStore, useOpenFile } from '@/features/ide';
import {
  buildMoveItems,
  buildRenameItem,
  canDropInto,
  isValidFileName,
  useMoveProjectFiles,
} from '@/features/move-project-files';
import { createProjectFile, deleteProjectFile } from '@/shared/api/files';
import { refreshSourceTreeChanges } from '@/shared/api/source-tree-cache';
import { toast } from '@/shared/ui/toast';
import { confirmDeletePaths, toastFileList } from './file-action-feedback';

export interface WorktreeDraft {
  kind: 'file' | 'dir';
  parentPath: string;
}

export function useWorktreeFileActions({
  projectId,
  worktreeId,
  worktreeBranch,
  draft,
  setDraft,
  setRenamePath,
}: {
  projectId: string;
  worktreeId: string;
  worktreeBranch: string;
  draft: WorktreeDraft | null;
  setDraft: (draft: WorktreeDraft | null) => void;
  setRenamePath: (path: string | null) => void;
}) {
  const openFile = useOpenFile();
  const qc = useQueryClient();
  const moveMutation = useMoveProjectFiles(projectId, worktreeId);
  const moveFiles = moveMutation.moveFiles;
  const finishCreate = useCallback(
    (name: string) => {
      if (!draft || !name.trim()) {
        setDraft(null);
        return;
      }
      const relPath = draft.parentPath ? `${draft.parentPath}/${name.trim()}` : name.trim();
      const kind = draft.kind;
      createProjectFile(projectId, { path: relPath, kind, worktreeId })
        .then(() => {
          if (kind === 'file') {
            openFile({
              source: 'project',
              projectId,
              path: relPath,
              worktreeId,
              worktreeBranch,
            });
          }
          void refreshSourceTreeChanges(qc, projectId, [{ kind: 'create', path: relPath }], {
            worktreeId,
          });
        })
        .catch((error: unknown) => {
          toast.add({
            title: 'Create failed',
            description: error instanceof Error ? error.message : undefined,
          });
        });
      setDraft(null);
    },
    [draft, projectId, worktreeId, worktreeBranch, openFile, qc, setDraft],
  );
  const handleDelete = useCallback(
    (path: string) => {
      void (async () => {
        if (!(await confirmDeletePaths([path]))) {
          return;
        }
        useIdeStore.getState().closeByEntity(projectId, 'file', path, worktreeId);
        deleteProjectFile(projectId, path, worktreeId)
          .then(() => {
            void refreshSourceTreeChanges(qc, projectId, [{ kind: 'delete', path }], {
              worktreeId,
            });
            toastFileList('Deleted', [path]);
          })
          .catch((error: unknown) => {
            toast.add({
              title: 'Delete failed',
              description: error instanceof Error ? error.message : undefined,
            });
          });
      })();
    },
    [projectId, worktreeId, qc],
  );
  const handleRenameFinish = useCallback(
    (path: string, name: string) => {
      setRenamePath(null);
      const trimmed = name.trim();
      if (!trimmed || trimmed === path.split('/').pop()) {
        return;
      }
      if (!isValidFileName(trimmed)) {
        toast.add({ title: 'Invalid file name', description: trimmed });
        return;
      }
      moveFiles([buildRenameItem(path, trimmed)]);
    },
    [moveFiles, setRenamePath],
  );
  const handleMoveInto = useCallback(
    (targetDir: string, paths: string[]) => {
      const items = buildMoveItems(paths, targetDir);
      if (items.length === 0 || !canDropInto(paths, targetDir)) {
        return;
      }
      moveFiles(items, { confirmReplace: true });
    },
    [moveFiles],
  );
  return { finishCreate, handleDelete, handleMoveInto, handleRenameFinish, moveFiles };
}
