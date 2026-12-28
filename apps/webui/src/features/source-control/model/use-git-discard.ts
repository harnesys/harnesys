import { useMutation, useQueryClient } from '@tanstack/react-query';
import { discardGit, type GitCheckoutScope, invalidateGitQueries } from '@/shared/api/git';
import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';
import { buildDiscardRequest, type FileEntry, isDeletableStatus } from './source-control';

export interface GitDiscardTarget {
  projectId: string;
  files: FileEntry[];
}

export function useGitDiscard(scope?: GitCheckoutScope) {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (targets: GitDiscardTarget[]) => {
      let count = 0;
      for (const target of targets) {
        const request = buildDiscardRequest(target.files);
        await discardGit(target.projectId, request.paths, request.untrackedPaths, scope);
        invalidateGitQueries(qc, target.projectId);
        count += target.files.length;
      }
      return count;
    },
    onSuccess: (count) => {
      toast.add({ title: `Discarded ${count} file(s)` });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Request failed';
      toast.add({ title: 'Discard failed', description: msg });
    },
  });
  const discard = async (targets: GitDiscardTarget[]): Promise<boolean> => {
    const files = targets.flatMap((target) => target.files);
    if (files.length === 0 || mutation.isPending) {
      return false;
    }
    const deletesUntracked = files.some((file) => isDeletableStatus(file.status));
    const confirmed = await alert.confirm({
      title: files.length === 1 ? 'Discard 1 file?' : `Discard ${files.length} files?`,
      description: deletesUntracked
        ? 'Uncommitted changes will be lost and untracked files deleted from disk. This cannot be undone.'
        : 'Uncommitted changes will be lost. This cannot be undone.',
      confirmText: 'Discard',
      variant: 'destructive',
    });
    if (!confirmed) {
      return false;
    }
    return mutation.mutateAsync(targets).then(
      () => true,
      () => false,
    );
  };
  return { discard, isPending: mutation.isPending };
}
