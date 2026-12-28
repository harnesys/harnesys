import { useIdeStore } from '@/features/ide';
import type { GitCheckoutScope } from '@/shared/api/git';
import { useStudioNavigation } from '@/shared/config/navigation';

export function useOpenGitHistory() {
  const { openGitHistory } = useStudioNavigation();
  return (projectId: string, scope?: GitCheckoutScope) => {
    useIdeStore.getState().openGitHistory(projectId, scope);
    if (!scope) {
      openGitHistory(projectId);
    }
  };
}

export function tabCheckout(tab: {
  worktreeId?: string;
  worktreeHostId?: string;
}): GitCheckoutScope | undefined {
  if (!tab.worktreeId || !tab.worktreeHostId) {
    return undefined;
  }
  return { hostId: tab.worktreeHostId, worktreeId: tab.worktreeId };
}
