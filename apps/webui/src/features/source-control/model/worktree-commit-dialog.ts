import { dialog } from '@/shared/services/overlay';
import { WorktreeCommitDialog, type WorktreeCommitDialogData } from '../ui/worktree-commit-dialog';

export function openWorktreeCommitDialog(input: WorktreeCommitDialogData) {
  return dialog.open(WorktreeCommitDialog, {
    title: 'Commit changes',
    description: 'Stage and commit all changes in this worktree.',
    layoutKey: 'git-worktree-commit',
    className: 'sm:max-w-md',
    data: input,
  });
}
