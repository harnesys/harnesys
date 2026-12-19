import type { Thread } from '@/entities/thread';
import { setThreadArchived } from '@/shared/api';
import { mutateThread } from './thread-members-mutation';

export function useThreadArchiveAction(): (thread: Thread) => void {
  return (thread) => {
    const archived = (thread.archivedAt ?? null) !== null;
    void mutateThread(() => setThreadArchived(thread.id, !archived));
  };
}
