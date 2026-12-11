import { dialog } from '@/shared/services/overlay';
import { BranchSwitcherDialog } from '../ui/branch-switcher-dialog';
import { NewBranchDialog, type NewBranchDialogData } from '../ui/git-branch-dialog';

export function openNewBranchDialog(input: NewBranchDialogData) {
  return dialog.open(NewBranchDialog, {
    title: input.from ? `New branch from '${input.from}'` : 'New branch',
    description: input.from ? `Create branch from ${input.from}` : 'Create a new branch from HEAD.',
    layoutKey: 'git-branch',
    className: 'sm:max-w-md',
    data: input,
  });
}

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
