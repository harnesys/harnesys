import { useGitPanelStore } from '@/features/source-control';
import { useAccordionStore } from './accordion.store';

export function focusGitComposer(projectId: string, worktreeId?: string): void {
  const accordion = useAccordionStore.getState();
  if (accordion.hidden.git) {
    accordion.setVisibility('git', true);
  }
  if (accordion.collapsed.git ?? false) {
    accordion.toggle('git');
  }
  useGitPanelStore.getState().requestCommitFocus(projectId, worktreeId);
}
