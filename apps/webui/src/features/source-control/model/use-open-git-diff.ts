import { useIdeStore } from '@/features/ide';
import { useStudioNavigation } from '@/shared/config/navigation';

export function useOpenGitDiff() {
  const { openDiff } = useStudioNavigation();
  return (projectId: string, path: string) => {
    useIdeStore.getState().openDiff(projectId, path);
    openDiff(projectId, path);
  };
}
