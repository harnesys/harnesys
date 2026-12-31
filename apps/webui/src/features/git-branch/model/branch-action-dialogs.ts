import { dialog } from '@/shared/services/overlay';
import { CheckoutRefDialog, type CheckoutRefDialogData } from '../ui/checkout-ref-dialog';
import { CompareRefDialog, type CompareRefDialogData } from '../ui/compare-ref-dialog';
import { NewWorktreeDialog, type NewWorktreeDialogData } from '../ui/new-worktree-dialog';
import { RenameBranchDialog, type RenameBranchDialogData } from '../ui/rename-branch-dialog';

export { openNewBranchDialog } from './new-branch-dialog';

export function openRenameBranchDialog(input: RenameBranchDialogData) {
  return dialog.open(RenameBranchDialog, {
    title: `Rename branch '${input.branch}'`,
    description: 'Rename this branch locally. Its upstream tracking configuration is updated.',
    layoutKey: 'git-branch-rename',
    className: 'sm:max-w-md',
    data: input,
  });
}

export function openCompareDialog(input: CompareRefDialogData) {
  const title = input.against
    ? `Compare '${input.ref}' with '${input.against}'`
    : `Diff '${input.ref}' with Working Tree`;
  return dialog.open(CompareRefDialog, {
    title,
    layoutKey: 'git-compare',
    className: 'sm:max-w-3xl',
    data: input,
  });
}

export function openCheckoutRefDialog(input: CheckoutRefDialogData) {
  return dialog.open(CheckoutRefDialog, {
    title: 'Checkout Tag or Revision',
    description: 'Checkout a tag or commit as detached HEAD.',
    layoutKey: 'git-checkout-ref',
    className: 'sm:max-w-md',
    data: input,
  });
}

export function openNewWorktreeDialog(input: NewWorktreeDialogData) {
  return dialog.open(NewWorktreeDialog, {
    title: input.from ? `New worktree from '${input.from}'` : 'New worktree',
    description: 'Create a standalone worktree without an issue.',
    layoutKey: 'git-worktree',
    className: 'sm:max-w-md',
    data: input,
  });
}
