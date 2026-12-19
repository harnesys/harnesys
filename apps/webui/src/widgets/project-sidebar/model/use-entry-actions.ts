import { useQueryClient } from '@tanstack/react-query';
import {
  downloadProjectEntry,
  duplicateProjectEntry,
  revealProjectEntry,
} from '@/shared/api/files';
import { invalidateGitQueries } from '@/shared/api/git';
import { refreshSourceTreeChanges } from '@/shared/api/source-tree-cache';
import { toast } from '@/shared/ui/toast';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function useEntryActions(projectId: string, worktreeId?: string) {
  const queryClient = useQueryClient();
  return {
    duplicate: (path: string) => {
      duplicateProjectEntry(projectId, path, worktreeId)
        .then((result) => {
          void refreshSourceTreeChanges(
            queryClient,
            projectId,
            [{ kind: 'create', path: result.path }],
            worktreeId ? { worktreeId } : undefined,
          );
          invalidateGitQueries(queryClient, projectId, { tree: false });
          toast.add({ title: 'Duplicated' });
        })
        .catch((error: unknown) => {
          toast.add({ title: errorMessage(error, 'Duplicate failed') });
        });
    },
    reveal: (path: string) => {
      revealProjectEntry(projectId, path, worktreeId).catch((error: unknown) => {
        toast.add({ title: errorMessage(error, 'Reveal failed') });
      });
    },
    download: (path: string, name: string, isDir: boolean) => {
      toast.add({ title: 'Preparing download…' });
      downloadProjectEntry(projectId, path, name, isDir, worktreeId).catch((error: unknown) => {
        toast.add({ title: errorMessage(error, 'Download failed') });
      });
    },
  };
}
