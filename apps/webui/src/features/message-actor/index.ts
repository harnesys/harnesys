import type { ActorRef } from '@harnesys/contracts';
import { useDeskStore } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import { openActorChat } from '@/features/switch-thread';
import { useStudioNavigation } from '@/shared/config/navigation';
import { toast } from '@/shared/ui/toast';

export function useMessageActor(): (actor: ActorRef) => void {
  const { openThread } = useStudioNavigation();
  return (actor: ActorRef) => {
    if (actor.status !== 'active') {
      return;
    }
    void openActorChat(actor.id)
      .then((thread) => {
        if (!thread?.orgId) {
          return;
        }
        useIdeStore.getState().openThread(thread.orgId, thread.agentId, thread.id);
        useDeskStore.getState().setFocusedThreadId(thread.id);
        openThread(thread.orgId, thread.id);
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not open chat',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      });
  };
}
