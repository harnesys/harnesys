import { type ReactNode, useEffect, useRef } from 'react';
import { HitlPrompt } from '@/features/send-message';
import { TabPauseBoundary } from '@/shared/lib/tab-pause';
import { cn } from '@/shared/lib/utils';
import { AppBackground } from '@/shared/ui/app-background';
import { useTheme } from '@/shared/ui/theme-provider';
import { toast } from '@/shared/ui/toast';
import { ChatComposer } from '@/widgets/chat-composer';
import { ThreadPanel } from '@/widgets/chat-transcript';
import { useAssistantChatStore } from '../model/assistant-chat.store';
import { ensureAssistantThread } from '../model/assistant-thread';
import { useAssistantChat } from '../model/use-assistant-chat';

export function AssistantChatBody({ open }: { open: boolean }) {
  const { background } = useTheme();
  const { ready, agent, thread } = useAssistantChat();
  useEnsureThread(open);
  let content: ReactNode = (
    <div className="flex flex-1 items-center justify-center px-4 text-center text-muted-foreground text-sm">
      {agent ? 'Starting chat...' : 'No agents yet. Create an agent to start chatting.'}
    </div>
  );
  if (!ready) {
    content = (
      <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
        Loading...
      </div>
    );
  } else if (agent && thread) {
    content = (
      <TabPauseBoundary paused={!open}>
        <div className="min-h-0 flex-1">
          <ThreadPanel threadId={thread.id} agent={agent} active={open} assistant />
        </div>
        <HitlPrompt threadId={thread.id} />
        <ChatComposer key={thread.id} thread={thread} agent={agent} assistant />
      </TabPauseBoundary>
    );
  }
  return (
    <div
      className={cn('relative flex min-h-0 flex-1 flex-col overflow-hidden', !open && 'hidden')}
      data-testid="assistant-chat-body"
    >
      <AppBackground variant={background} />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">{content}</div>
    </div>
  );
}

function useEnsureThread(open: boolean) {
  const { ready, agent, thread } = useAssistantChat();
  const setThread = useAssistantChatStore((state) => state.setThread);
  const creating = useRef(false);
  useEffect(() => {
    if (!open || !ready || !agent || thread || creating.current) {
      return;
    }
    creating.current = true;
    void ensureAssistantThread(agent.id, agent.orgId)
      .then((threadId) => {
        if (threadId) {
          setThread(agent.id, threadId);
        }
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not start chat',
          description: error instanceof Error ? error.message : undefined,
        });
      })
      .finally(() => {
        creating.current = false;
      });
  }, [open, ready, agent, thread, setThread]);
}
