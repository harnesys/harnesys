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

export interface ThreadDeleteOptions {
  navigate?: boolean;
}

type ThreadNavigation = Pick<ReturnType<typeof useStudioNavigation>, 'openDesk' | 'openThread'>;

async function finishDeleteThread(
  thread: Thread,
  confirmed: NonNullable<Awaited<ReturnType<typeof confirmDeleteThread>>>,
  navigate: boolean,
  navigation: ThreadNavigation,
): Promise<void> {
  const projectId = thread.orgId;
  try {
    const next = await closeThread(thread.id, thread);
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
    if (!navigate) {
      return;
    }
    if (next && useThreadStore.getState().byId(next)) {
      navigation.openThread(projectId, next);
    } else {
      navigation.openDesk();
    }
  } catch (error) {
    toast.add({
      title: 'Could not delete thread',
      description: error instanceof Error ? error.message : 'Request failed',
    });
  }
}

export function useThreadDeleteAction(): (thread: Thread, options?: ThreadDeleteOptions) => void {
  const navigation = useStudioNavigation();
  return (thread, options) => {
    const navigate = options?.navigate ?? true;
    void confirmDeleteThread(thread).then(async (confirmed) => {
      if (!confirmed) {
        return;
      }
      await finishDeleteThread(thread, confirmed, navigate, navigation);
    });
  };
}
