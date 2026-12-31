import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';

const DIALOG_PREVIEW_LIMIT = 5;

function previewPaths(paths: string[]): string {
  const shown = paths.slice(0, DIALOG_PREVIEW_LIMIT).join('\n');
  const hidden = paths.length - DIALOG_PREVIEW_LIMIT;
  return hidden > 0 ? `${shown}\n+${hidden} more` : shown;
}

export async function confirmDeletePaths(paths: string[]): Promise<boolean> {
  if (paths.length === 0) {
    return false;
  }
  const multiple = paths.length > 1;
  return alert.confirm({
    title: multiple ? `Delete ${paths.length} items?` : `Delete ${paths[0]}?`,
    description: multiple
      ? `This permanently deletes:\n${previewPaths(paths)}`
      : 'This permanently deletes the file or folder.',
    confirmText: multiple ? `Delete ${paths.length} items` : 'Delete',
    variant: 'destructive',
    testId: 'files-delete-dialog',
  });
}

export function toastFileList(action: 'Deleted' | 'Pasted', paths: string[]): void {
  if (paths.length === 0) {
    return;
  }
  const multiple = paths.length > 1;
  toast.add({
    title: multiple ? `${action} ${paths.length} items` : `${action} ${paths[0]}`,
    ...(multiple ? { description: paths.join('\n') } : {}),
  });
}
