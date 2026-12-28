import type { RepositoryWorktree } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { checkoutGitFileStatusQueryKey, getCheckoutGitFileStatus } from '@/shared/api/git';
import { gitDecorationsEnabled, useGitDecorationsMode } from '@/shared/lib/git-decorations';

export function useWorktreeGitDecorations(
  projectId: string,
  worktree: RepositoryWorktree,
  expanded: boolean,
) {
  const [decorationsMode] = useGitDecorationsMode();
  const gitFileStatusQuery = useQuery({
    queryKey: checkoutGitFileStatusQueryKey(projectId, worktree.id),
    queryFn: () =>
      getCheckoutGitFileStatus(projectId, {
        hostId: worktree.hostId,
        worktreeId: worktree.id,
      }),
    enabled: expanded,
    staleTime: 4000,
    refetchInterval: expanded ? 5000 : false,
    refetchOnWindowFocus: true,
  });
  const showGitDecorations = gitDecorationsEnabled(projectId, decorationsMode);
  const gitMap = useMemo(() => gitFileStatusQuery.data?.map ?? {}, [gitFileStatusQuery.data?.map]);
  const gitStagedPaths = useMemo(
    () => new Set(gitFileStatusQuery.data?.stagedPaths ?? []),
    [gitFileStatusQuery.data?.stagedPaths],
  );
  return { gitMap, gitStagedPaths, showGitDecorations };
}
