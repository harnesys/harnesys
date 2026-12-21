import { useCallback, useRef } from 'react';
import { sendMessage } from '@/features/send-message';
import { toast } from '@/shared/ui/toast';
import { advanceAvatarAnecdoteClick, browserAnecdotePrompt } from './anecdote';

export function useAgentAnecdote({
  agentId,
  threadId,
  disabled = false,
  ensureThreadId,
}: {
  agentId: string | null;
  threadId: string | null;
  disabled?: boolean;
  ensureThreadId?: () => Promise<string | null>;
}) {
  const clicks = useRef({ key: '', count: 0 });
  const pending = useRef(false);
  return useCallback(() => {
    if (!agentId || disabled || pending.current) {
      return;
    }
    const key = `${agentId}:${threadId ?? ''}`;
    if (clicks.current.key !== key) {
      clicks.current = { key, count: 0 };
    }
    const next = advanceAvatarAnecdoteClick(clicks.current.count);
    clicks.current.count = next.count;
    if (!next.triggered) {
      return;
    }
    pending.current = true;
    void tellAnecdote({ threadId, ensureThreadId })
      .catch((error: unknown) => {
        toast.add({
          title: 'Could not send',
          description: error instanceof Error ? error.message : 'Request failed',
        });
      })
      .finally(() => {
        pending.current = false;
      });
  }, [agentId, disabled, ensureThreadId, threadId]);
}

async function tellAnecdote({
  threadId,
  ensureThreadId,
}: {
  threadId: string | null;
  ensureThreadId?: () => Promise<string | null>;
}): Promise<void> {
  const targetThreadId = threadId ?? (await ensureThreadId?.());
  if (!targetThreadId) {
    return;
  }
  await sendMessage({
    threadId: targetThreadId,
    content: browserAnecdotePrompt(),
  });
}
