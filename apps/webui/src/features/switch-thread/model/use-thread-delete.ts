import type { Thread } from '@/entities/thread';
import { useThreadStore } from '@/entities/thread';
import { useIdeStore } from '@/features/ide';
import { useStudioNavigation } from '@/shared/config/navigation';
import { toast } from '@/shared/ui/toast';
import { closeThread } from './switch-thread';
import { confirmDeleteThread, deleteThreadLinkedResources } from './thread-dialogs';

export function canDeleteThread(thread: Thread): boolean {
  return thread.kind === 'chat' || thread.kind === 'group' || thread.kind === 'issue';
}

export function useThreadDeleteAction(): (thread: Thread) => void {
  const { openDesk, openThread } = useStudioNavigation();
  return (thread) => {
    void confirmDeleteThread(thread).then(async (confirmed) => {
      if (!confirmed) {
        return;
      }
      const projectId = thread.orgId;
      try {
        const next = await closeThread(thread.id);
        try {
          await deleteThreadLinkedResources(confirmed);
        } catch (error) {
          toast.add({
            title: 'Could not delete linked issue or automations',
            description: error instanceof Error ? error.message : 'Request failed',
          });
        }
        if (!projectId) {
          return;
        }
        useIdeStore.getState().closeByEntity(projectId, 'thread', thread.id);
        if (next && useThreadStore.getState().byId(next)) {
          openThread(projectId, next);
        } else {
          openDesk();
        }
      } catch (error) {
        toast.add({
          title: 'Could not delete thread',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      }
    });
  };
}
