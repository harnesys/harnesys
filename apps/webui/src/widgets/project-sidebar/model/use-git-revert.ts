import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildDiscardRequest, type FileEntry, isDeletableStatus } from '@/features/source-control';
import { discardGit } from '@/shared/api/git';
import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';
import { invalidateGitRepoQueries } from '../ui/git-menu';

export interface GitRevertTarget {
  projectId: string;
  files: FileEntry[];
}

export function useGitRevert() {
  const qc = useQueryClient();
  const revertMutation = useMutation({
    mutationFn: async (targets: GitRevertTarget[]) => {
      let count = 0;
      for (const target of targets) {
        const request = buildDiscardRequest(target.files);
        await discardGit(target.projectId, request.paths, request.untrackedPaths);
        invalidateGitRepoQueries(qc, target.projectId);
        count += target.files.length;
      }
      return count;
    },
    onSuccess: (count) => {
      toast.add({ title: `Reverted ${count} file(s)` });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Request failed';
      toast.add({ title: 'Revert failed', description: msg });
    },
  });
  const revert = async (targets: GitRevertTarget[]): Promise<boolean> => {
    const files = targets.flatMap((target) => target.files);
    if (files.length === 0 || revertMutation.isPending) {
      return false;
    }
    const deletesUntracked = files.some((file) => isDeletableStatus(file.status));
    const confirmed = await alert.confirm({
      title: files.length === 1 ? 'Revert 1 file?' : `Revert ${files.length} files?`,
      description: deletesUntracked
        ? 'Uncommitted changes will be lost and untracked files deleted from disk. This cannot be undone.'
        : 'Uncommitted changes will be lost. This cannot be undone.',
      confirmText: 'Revert',
      variant: 'destructive',
    });
    if (!confirmed) {
      return false;
    }
    return revertMutation.mutateAsync(targets).then(
      () => true,
      () => false,
    );
  };
  return { revert, isPending: revertMutation.isPending };
}
