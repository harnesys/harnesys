import { useIdeStore } from '@/features/ide';
import type { GitCheckoutScope } from '@/shared/api/git';
import { useStudioNavigation } from '@/shared/config/navigation';

export function useOpenGitDiff() {
  const { openDiff } = useStudioNavigation();
  return (projectId: string, path: string, scope?: GitCheckoutScope) => {
    useIdeStore.getState().openDiff(projectId, path, scope);
    if (!scope) {
      openDiff(projectId, path);
    }
  };
}
