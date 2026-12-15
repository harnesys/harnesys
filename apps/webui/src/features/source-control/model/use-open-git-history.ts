import { useIdeStore } from '@/features/ide';
import { useStudioNavigation } from '@/shared/config/navigation';

export function useOpenGitHistory() {
  const { openGitHistory } = useStudioNavigation();
  return (projectId: string) => {
    useIdeStore.getState().openGitHistory(projectId);
    openGitHistory(projectId);
  };
}
