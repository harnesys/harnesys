import { useQueryClient } from '@tanstack/react-query';
import type { Thread } from '@/entities/thread';
import { setThreadArchived } from '@/shared/api';
import { mutateThread } from './thread-members-mutation';

export function useThreadArchiveAction(): (thread: Thread) => void {
  const queryClient = useQueryClient();
  return (thread) => {
    const archived = (thread.archivedAt ?? null) !== null;
    void mutateThread(() => setThreadArchived(thread.id, !archived)).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['desk', 'threads'] });
    });
  };
}
