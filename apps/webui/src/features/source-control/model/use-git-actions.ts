import { useMutation, useQueryClient } from '@tanstack/react-query';
import { openNewBranchDialog } from '@/features/git-branch';
import { getActiveOrgId } from '@/shared/api/active-org';
import { selfNodeCached } from '@/shared/api/fleet';
import {
  commitGit,
  fetchGit,
  type GitCheckoutScope,
  initGit,
  invalidateGitQueries,
  mergeGitBranch,
  pullGit,
  pushGit,
  revertGit,
  stageGit,
  unstageGit,
} from '@/shared/api/git';
import { generateCommitMessage } from '@/shared/api/git-commit-message';
import { deleteGitBranch } from '@/shared/api/sources';
import { toast } from '@/shared/ui/toast';

export function useGitActions(projectId: string, scope?: GitCheckoutScope) {
  const qc = useQueryClient();
  const invalidate = () => invalidateGitQueries(qc, projectId);
  const stageMutation = useMutation({
    mutationFn: (paths: string[]) => stageGit(projectId, paths, scope),
    onSuccess: (_result, paths) => {
      invalidate();
      toast.add({ title: paths.length === 0 ? 'Staged all' : `Staged ${paths.length}` });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Stage failed', description: errorMessage(err) });
    },
  });
  const unstageMutation = useMutation({
    mutationFn: (paths: string[]) => unstageGit(projectId, paths, scope),
    onSuccess: (_result, paths) => {
      invalidate();
      toast.add({ title: paths.length === 0 ? 'Unstaged all' : `Unstaged ${paths.length}` });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Unstage failed', description: errorMessage(err) });
    },
  });
  const commitMutation = useMutation({
    mutationFn: async (input: { message: string; paths: string[]; amend: boolean }) => {
      await commitGit(projectId, input.message, input.paths, input.amend, scope);
      return input;
    },
    onSuccess: () => {
      invalidate();
      toast.add({ title: 'Committed' });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Commit failed', description: errorMessage(err) });
    },
  });
  const generateMutation = useMutation({
    mutationFn: (input: { paths: string[]; onDelta: (text: string) => void }) =>
      generateCommitMessage(projectId, input.paths, input.onDelta, undefined, scope),
    onError: (err: unknown) => {
      toast.add({ title: 'Commit message failed', description: errorMessage(err) });
    },
  });
  const fetchMutation = useMutation({
    mutationFn: () => fetchGit(projectId, scope),
    onSuccess: () => {
      invalidate();
      toast.add({ title: 'Fetched from remote' });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Fetch failed', description: errorMessage(err) });
    },
  });
  const pullMutation = useMutation({
    mutationFn: () => pullGit(projectId, scope),
    onSuccess: () => {
      invalidate();
      toast.add({ title: 'Pulled' });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Pull failed', description: errorMessage(err) });
    },
  });
  const pushMutation = useMutation({
    mutationFn: () => pushGit(projectId, scope),
    onSuccess: () => {
      invalidate();
      toast.add({ title: 'Pushed' });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Push failed', description: errorMessage(err) });
    },
  });
  const revertMutation = useMutation({
    mutationFn: (sha: string) => revertGit(projectId, sha, scope),
    onSuccess: (_result, sha) => {
      invalidate();
      toast.add({ title: `Reverted ${sha.slice(0, 7)}` });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Revert failed', description: errorMessage(err) });
    },
  });
  const mergeMutation = useMutation({
    mutationFn: (branch: string) => mergeGitBranch(projectId, branch, scope),
    onSuccess: (_result, branch) => {
      invalidate();
      toast.add({ title: `Merged '${branch}'` });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Merge failed', description: errorMessage(err) });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: (branch: string) => {
      const orgId = getActiveOrgId();
      const hostId = selfNodeCached();
      if (!orgId || !hostId) {
        throw new Error('No active org or host');
      }
      return deleteGitBranch(orgId, projectId, branch, hostId);
    },
    onSuccess: () => {
      invalidate();
      toast.add({ title: 'Branch deleted' });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Delete branch failed', description: errorMessage(err) });
    },
  });
  const initMutation = useMutation({
    mutationFn: () => initGit(projectId),
    onSuccess: () => {
      invalidate();
      toast.add({ title: 'Git repository initialized' });
    },
    onError: (err: unknown) => {
      toast.add({ title: 'Could not initialize git', description: errorMessage(err) });
    },
  });
  const handleNewBranch = (from?: string) => {
    void openNewBranchDialog({
      sourceId: projectId,
      ...(scope ? { worktreeId: scope.worktreeId } : {}),
      ...(from ? { from } : {}),
    });
  };
  const handleBranchFrom = (sha: string) => {
    handleNewBranch(sha.slice(0, 7));
  };
  const handleAddAll = () => {
    stageMutation.mutate([]);
  };
  const handleAddSelected = (paths: string[]) => {
    if (paths.length === 0) {
      return;
    }
    stageMutation.mutate(paths);
  };
  const handlePush = () => {
    pushMutation.mutate();
  };
  const handlePull = () => {
    pullMutation.mutate();
  };
  const handleFetch = () => {
    fetchMutation.mutate();
  };
  return {
    stageMutation,
    unstageMutation,
    commitMutation,
    generateMutation,
    fetchMutation,
    pullMutation,
    pushMutation,
    revertMutation,
    mergeMutation,
    deleteMutation,
    initMutation,
    handleNewBranch,
    handleBranchFrom,
    handleAddAll,
    handleAddSelected,
    handlePush,
    handlePull,
    handleFetch,
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Request failed';
}
