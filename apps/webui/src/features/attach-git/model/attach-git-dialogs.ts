import { dialog } from '@/shared/services/overlay';
import { AttachGitDialog } from '../ui/attach-git-dialog';

export function openAttachGitDialog() {
  return dialog.open(AttachGitDialog, {
    title: 'Add git repository',
    description: 'Clone a public HTTPS repository as an org source.',
    className: 'sm:max-w-md',
    testId: 'attach-git-dialog',
  });
}
