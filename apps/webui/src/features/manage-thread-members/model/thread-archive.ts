import { useQueryClient } from '@tanstack/react-query';
import type { Thread } from '@/entities/thread';
import { useIdeStore } from '@/features/ide';
import { setThreadArchived } from '@/shared/api';
import { mutateThread } from './thread-members-mutation';

export function useThreadArchiveAction(): (thread: Thread) => void {
  const queryClient = useQueryClient();
  return (thread) => {
    const archived = (thread.archivedAt ?? null) !== null;
    const nextArchived = !archived;
    void mutateThread(() => setThreadArchived(thread.id, nextArchived)).then((updated) => {
      if (!updated) {
        return;
      }
      if (nextArchived && thread.orgId) {
        useIdeStore.getState().closeByEntity(thread.orgId, 'thread', thread.id);
      }
      void queryClient.invalidateQueries({ queryKey: ['desk', 'threads'] });
    });
  };
}
