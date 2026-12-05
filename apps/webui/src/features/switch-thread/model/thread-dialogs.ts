import type { Thread } from '@/entities/thread';
import { threadDeleteImpact } from '@/shared/api';
import { alert } from '@/shared/services/overlay';

function automationsWarning(labels: readonly string[] | null): string {
  if (labels === null) {
    return 'Automations that wake this thread could not be checked; any active one will be paused.';
  }
  if (labels.length === 0) {
    return '';
  }
  const names = labels.join(', ');
  const count = labels.length === 1 ? '1 automation' : `${labels.length} automations`;
  return ` ${count} will be paused (it wakes this thread): ${names}. Retarget it after deletion to keep it firing.`;
}

export async function confirmDeleteThread(thread: Thread) {
  const impact = await threadDeleteImpact(thread.id)
    .then((result) => result.automations.map((entry) => entry.label))
    .catch(() => null);
  return alert.confirm({
    title: `Delete ${thread.title}?`,
    description: `Messages and history for this thread will be permanently deleted.${automationsWarning(impact)}`,
    confirmText: 'Delete thread',
    variant: 'destructive',
    testId: 'delete-thread-dialog',
  });
}
