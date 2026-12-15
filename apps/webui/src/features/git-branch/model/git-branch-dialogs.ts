import { dialog } from '@/shared/services/overlay';
import { BranchSwitcherDialog } from '../ui/branch-switcher-dialog';

export { openNewBranchDialog } from './new-branch-dialog';

export function openBranchSwitcherDialog(input: {
  sourceId: string;
  worktreeId?: string;
  currentBranch?: string | null;
  initialBranch?: string;
}) {
  return dialog.open(BranchSwitcherDialog, {
    title: 'Switch branch',
    description: input.worktreeId
      ? 'Checkout a branch in this worktree.'
      : 'Checkout a branch in the active checkout.',
    layoutKey: 'git-branch-switcher',
    className: 'sm:max-w-md',
    data: input,
  });
}
