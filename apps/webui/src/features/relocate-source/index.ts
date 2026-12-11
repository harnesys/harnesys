import { dialog } from '@/shared/services/overlay';
import type { RelocateSourceTarget } from './model/types';
import { RelocateSourceDialog } from './ui/relocate-source-dialog';

export function openRelocateSourceDialog(
  target: RelocateSourceTarget,
  orgId: string,
  hostId?: string,
): Promise<boolean | null> {
  return dialog.open(RelocateSourceDialog, {
    title: 'Relocate source',
    description: 'Move the source and its worktrees, or adopt a folder moved outside the app.',
    className: 'sm:max-w-lg',
    testId: 'relocate-source-dialog',
    data: { orgId, target, ...(hostId ? { hostId } : {}) },
  });
}
