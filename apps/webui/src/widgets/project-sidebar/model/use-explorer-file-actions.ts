import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useIdeStore, useOpenFile } from '@/features/ide';
import {
  buildMoveItems,
  buildRenameItem,
  canDropInto,
  isValidFileName,
  useMoveProjectFiles,
} from '@/features/move-project-files';
import { createProjectFile, deleteProjectFile, writeProjectFileContent } from '@/shared/api/files';
import { gitFileStatusQueryKey } from '@/shared/api/git';
import { refreshSourceTreeChanges } from '@/shared/api/source-tree-cache';
import { toast } from '@/shared/ui/toast';
import type { ExplorerCreateDraft, ViewerCreateTemplate } from './explorer-draft.store';
import { confirmDeletePaths, toastFileList } from './file-action-feedback';
import { fetchViewerTemplate } from './viewer-creates';

export function useExplorerFileActions({
  projectId,
  createDraft,
  cancelCreate,
  ensureDirOpen,
  setRenamePath,
}: {
  projectId: string;
  createDraft: ExplorerCreateDraft | null;
  cancelCreate: () => void;
  ensureDirOpen: (dirPath: string) => void;
  setRenamePath: (path: string | null) => void;
}) {
  const openFile = useOpenFile();
  const qc = useQueryClient();
  const moveMutation = useMoveProjectFiles(projectId);
  const moveFiles = moveMutation.moveFiles;
  const invalidateGitStatus = useCallback(() => {
    void qc.invalidateQueries({ queryKey: gitFileStatusQueryKey(projectId) });
    void qc.invalidateQueries({ queryKey: ['projects', projectId, 'git', 'status'] });
  }, [qc, projectId]);
  const createMutation = useMutation({
    mutationFn: async (input: {
      path: string;
      kind: 'file' | 'dir';
      template?: ViewerCreateTemplate;
    }) => {
      await createProjectFile(projectId, { path: input.path, kind: input.kind });
      if (input.kind === 'file' && input.template) {
        const content = await fetchViewerTemplate(input.template);
        await writeProjectFileContent(projectId, { path: input.path, content });
      }
      return { path: input.path };
    },
    onSuccess: (result) => {
      void refreshSourceTreeChanges(qc, projectId, [{ kind: 'create', path: result.path }]);
      invalidateGitStatus();
    },
    onError: (error: unknown) => {
      toast.add({
        title: 'Create failed',
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (path: string) => deleteProjectFile(projectId, path),
    onSuccess: (_data, path) => {
      void refreshSourceTreeChanges(qc, projectId, [{ kind: 'delete', path }]);
      invalidateGitStatus();
      toastFileList('Deleted', [path]);
    },
  });
  const createFile = createMutation.mutate;
  const createFileAsync = createMutation.mutateAsync;
  const deleteFile = deleteMutation.mutate;
  const finishCreate = useCallback(
    (name: string) => {
      if (!createDraft || !name.trim()) {
        cancelCreate();
        return;
      }
      const typedName = name.trim();
      const extension = createDraft.template?.extension ?? '';
      const entryName =
        extension !== '' && !typedName.toLowerCase().endsWith(extension.toLowerCase())
          ? `${typedName}${extension}`
          : typedName;
      const relPath = createDraft.parentPath ? `${createDraft.parentPath}/${entryName}` : entryName;
      if (createDraft.kind === 'file' && createDraft.template) {
        // Template content must land before the viewer opens the file.
        void createFileAsync({ path: relPath, kind: 'file', template: createDraft.template })
          .then(() => {
            openFile({ source: 'project', projectId, path: relPath });
          })
          .catch((error: unknown) => {
            toast.add({
              title: 'Failed to create file from template',
              description: error instanceof Error ? error.message : undefined,
            });
          });
        cancelCreate();
        return;
      }
      if (createDraft.kind === 'file') {
        void createFileAsync({ path: relPath, kind: 'file' })
          .then(() => {
            openFile({ source: 'project', projectId, path: relPath });
          })
          .catch(() => undefined);
      } else {
        createFile({ path: relPath, kind: 'dir' });
        ensureDirOpen(createDraft.parentPath);
      }
      cancelCreate();
    },
    [createDraft, cancelCreate, createFileAsync, createFile, openFile, projectId, ensureDirOpen],
  );
  const handleDelete = useCallback(
    (path: string) => {
      void (async () => {
        if (!(await confirmDeletePaths([path]))) {
          return;
        }
        deleteFile(path);
        useIdeStore.getState().closeByEntity(projectId, 'file', path);
      })();
    },
    [deleteFile, projectId],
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
  return { finishCreate, handleDelete, handleMoveInto, handleRenameFinish, moveFiles };
}
