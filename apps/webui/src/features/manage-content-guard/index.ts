import { dialog } from '@/shared/services/overlay';
import { ContentGuardPage } from './content-guard-page';
import { GuardFileCheckDialog, type GuardFileCheckSeed } from './ui/guard-file-check-dialog';

export { ContentGuardPage };

export function openGuardFileCheckDialog(seed: GuardFileCheckSeed): Promise<null> {
  return dialog.open(GuardFileCheckDialog, {
    title: 'Content guard check',
    description: 'The guard prefilter and decision model see this file as untrusted tool output.',
    className: 'sm:max-w-2xl',
    testId: 'content-guard-file-check-dialog',
    data: seed,
  });
}
