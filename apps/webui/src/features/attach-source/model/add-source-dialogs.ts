import { dialog } from '@/shared/services/overlay';
import { AddSourceDialog } from '../ui/add-source-dialog';
import type { AddSourceSeed } from './add-source-fields';

export function openAddSourceDialog(seed: AddSourceSeed = {}) {
  return dialog.open(AddSourceDialog, {
    title: 'Add source',
    description: 'Attach a local or SSH folder or a remote git repository as a source.',
    className: 'sm:max-w-md',
    testId: 'add-source-dialog',
    data: seed,
  });
}
