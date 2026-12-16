import { useQueryClient } from '@tanstack/react-query';
import { useIdeStore } from '@/features/ide';
import { collapseToRoots } from '@/features/move-project-files';
import { useGitActions } from '@/features/source-control';
import { deleteProjectFile } from '@/shared/api/files';
import { invalidateGitQueries } from '@/shared/api/git';
import { useShortcut } from '@/shared/services/shortcuts';
import { toast } from '@/shared/ui/toast';
import { useFileSelectionStore } from './file-selection.store';

export function useFilesHotkey(projectId: string) {
  const qc = useQueryClient();
  const { stageMutation } = useGitActions(projectId);
  const stage = stageMutation.mutate;
  const filesActive = useFileSelectionStore(
    (state) =>
      projectId !== '' &&
      state.filesActive &&
      state.projectId === projectId &&
      !state.scopeWorktreeId,
  );

  const invalidate = () => {
    invalidateGitQueries(qc, projectId);
  };
  const runDelete = (paths: string[]) => {
    const roots = collapseToRoots(paths);
    if (roots.length === 0) {
      return;
    }
    for (const path of roots) {
      useIdeStore.getState().closeByEntity(projectId, 'file', path);
    }
    void Promise.all(roots.map((path) => deleteProjectFile(projectId, path)))
      .then(() => {
        invalidate();
        toast.add({ title: `Deleted ${roots.length}` });
      })
      .catch((err: unknown) => {
        invalidate();
        toast.add({
          title: 'Delete failed',
          description: err instanceof Error ? err.message : 'Unknown error',
        });
      });
  };

  useShortcut(
    'files.stage',
    () => {
      const store = useFileSelectionStore.getState();
      stage(store.selectedPaths);
    },
    { enabled: filesActive },
  );
  useShortcut(
    'files.delete',
    () => {
      runDelete(useFileSelectionStore.getState().selectedPaths);
    },
    { enabled: filesActive },
  );
}
