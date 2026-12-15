import { dialog } from '@/shared/services/overlay';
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
