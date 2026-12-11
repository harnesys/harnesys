import { dialog } from '@/shared/services/overlay';
import type { DetachSourceTarget } from './model/types';
import { DetachSourceDialog } from './ui/detach-source-dialog';

export function openDetachSourceDialog(
  target: DetachSourceTarget,
  orgId: string,
): Promise<boolean | null> {
  return dialog.open(DetachSourceDialog, {
    title: 'Detach source',
    description: 'Choose whether the files on disk are removed with the source.',
    className: 'sm:max-w-md',
    testId: 'detach-source-dialog',
    data: { orgId, target },
  });
}
