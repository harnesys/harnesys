import { dialog } from '@/shared/services/overlay';
import { AddSourceDialog } from '../ui/add-source-dialog';
import { PrepareSourceDialog, type PrepareSourceSeed } from '../ui/prepare-source-dialog';
import type { AddSourceSeed } from './add-source-fields';

export function openAddSourceDialog(seed: AddSourceSeed = {}) {
  return dialog.open(AddSourceDialog, {
    title: 'Add source',
    description:
      'Attach a folder, a Git clone, or an add-on source. Choose the host and destination first.',
    className: 'sm:max-w-lg',
    testId: 'add-source-dialog',
    data: seed,
  });
}

export function openPrepareSourceDialog(seed: PrepareSourceSeed) {
  return dialog.open(PrepareSourceDialog, {
    title: 'Prepare source',
    description: 'Choose the destination for this host before cloning.',
    className: 'sm:max-w-lg',
    testId: 'prepare-source-dialog',
    data: seed,
  });
}
